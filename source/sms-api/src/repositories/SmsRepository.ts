import secret from "@/config/secret";
import { HttpException } from "@/exceptions/HttpException";
import CommonHelper from "@/helpers/CommonHelper";
import {
  IDeleteSmsRequest,
  IOverviewStatsRequest,
  ISmsNotificationRequest,
  ISmsOmniRequest,
  ISmsRequest,
} from "@/interfaces/ISmsRequest";
import { ContactModel } from "@/models/ContactModel";
import { DidMessageListModel } from "@/models/DidMessageListModel";
import { DidSmsListModel } from "@/models/DidSmsListModel";
import { handleInboundKeyword, isOptedOut } from "@/helpers/optout";
import { OmniChatList } from "@/models/OmniChatListModel";
import { OmniDidList } from "@/models/OmniDidListModel";
import { SmsLogModel } from "@/models/SmsLogModel";
import AISetting from "@/models/sqlModels/AiSetting";
import Company from "@/models/sqlModels/Company";
import OmaniChannel from "@/models/sqlModels/OmniChannel";
import { IUser } from "@/RequestWithUser";
import { AlertApiService } from "@/services/AlertApiService";
import { NotificationApiService } from "@/services/NotificationApiService";
import axios from "axios";
import https from "https";
import moment from "moment";
import qs from "qs";
import { Op } from "sequelize";
import Telnyx from "telnyx";

const telnyx = Telnyx(`${secret.TELNYX_SEND_SMS_API_KEY}`);
const didwwHttpsAgent = new https.Agent({
  family: 4,
  keepAlive: true,
});
const isValidDate = (value: Date): boolean => !Number.isNaN(value.getTime());
const buildBlockedMessage = (retryAfterSeconds?: number | null) =>
  retryAfterSeconds && retryAfterSeconds > 0
    ? `SMS sending is temporarily blocked. Please try again after ${retryAfterSeconds} seconds`
    : "SMS sending is temporarily blocked. Please try again later";

export class SmsRepository {
  private static async ensureCompanyServiceActive(companyUuid: string, serviceFlag: "sms_active" | "ai_active") {
    const company = await Company.findOne({
      attributes: ["uuid", serviceFlag],
      where: { uuid: companyUuid },
      paranoid: false,
      raw: true,
    });

    if (!company) {
      throw new HttpException(404, "Company not found");
    }

    if (!company[serviceFlag]) {
      throw new HttpException(
        422,
        serviceFlag === "sms_active" ? "SMS service is currently deactive" : "AI service is currently deactive",
      );
    }

    return company;
  }

  private static buildActionContext(userData: IUser, payload?: Record<string, any>) {
    return {
      scopeType: "user",
      scopeValue: userData?.userUuid || userData?.companyUuid || "",
      userUuid: userData?.userUuid || null,
      companyUuid: userData?.companyUuid || null,
      payload: payload || {},
    };
  }

  private static async enforceOutboundSecurity(
    userData: IUser,
    serviceFlag: "sms_active" | "ai_active",
    payload?: Record<string, any>,
  ) {
    await this.ensureCompanyServiceActive(String(userData?.companyUuid || ""), serviceFlag);

    const actionContext = this.buildActionContext(userData, payload);
    const block = await AlertApiService.checkActionBlock({
      rule_key: "sms_outbound_velocity",
      context: actionContext,
    });

    if (block?.isBlocked) {
      throw new HttpException(429, buildBlockedMessage(block.retryAfterSeconds));
    }

    return actionContext;
  }

  private static async recordOutboundSecuritySignal(actionContext: Record<string, any>) {
    try {
      return await AlertApiService.evaluateAction({
        rule_key: "sms_outbound_velocity",
        mode: "signal",
        service: "mycountrymobile-sms-api",
        context: actionContext,
      });
    } catch (error: any) {
      console.error("Failed to record outbound security signal:", error?.response?.data || error?.message || error);
      return null;
    }
  }

  private static async emitMessagingVelocityAlert({
    ruleKey,
    userUuid,
    companyUuid,
    scopeValue,
    payload,
  }: {
    ruleKey: string;
    userUuid?: string | null;
    companyUuid?: string | null;
    scopeValue: string;
    payload?: Record<string, any>;
  }): Promise<void> {
    try {
      if (!scopeValue) {
        return;
      }

      await AlertApiService.ingestAlert({
        service: "mycountrymobile-sms-api",
        rule_key: ruleKey,
        mode: "signal",
        notify_user: false,
        context: {
          scopeType: "user",
          scopeValue,
          userUuid: userUuid || null,
          companyUuid: companyUuid || null,
          payload: payload || {},
        },
      });
    } catch (error: any) {
      console.error(`Failed to ingest messaging alert ${ruleKey}:`, error?.response?.data || error?.message || error);
    }
  }

  private static async emitOutboundSmsAlert(userData: IUser, payload: Record<string, any>): Promise<void> {
    const scopeValue = userData?.userUuid || userData?.companyUuid || "";
    await this.emitMessagingVelocityAlert({
      ruleKey: "sms_outbound_velocity",
      userUuid: userData?.userUuid,
      companyUuid: userData?.companyUuid,
      scopeValue,
      payload,
    });
  }

  private static async emitSmsFailureAlert({
    userUuid,
    companyUuid,
    payload,
  }: {
    userUuid?: string | null;
    companyUuid?: string | null;
    payload: Record<string, any>;
  }): Promise<void> {
    const scopeValue = userUuid || companyUuid || "";
    await this.emitMessagingVelocityAlert({
      ruleKey: "sms_delivery_failure_velocity",
      userUuid,
      companyUuid,
      scopeValue,
      payload,
    });
  }

  public static async sendSmsByDidww(requestData: ISmsRequest, userData: IUser): Promise<any> {
    try {
      // A recipient who texted STOP must receive nothing more (CTIA + FCC
      // revocation rule). Checked before anything is composed, billed or sent.
      if (await isOptedOut(requestData?.from, requestData?.to)) {
        throw new Error("Recipient has opted out of messages (STOP). Message not sent.");
      }
      const serverIp = CommonHelper.getServerIp();
      console.log("📡 Server Outbound IP:", serverIp);

      const userDetails = requestData?.user_details;
      const destinationCountry = requestData?.destination_country;
      const partialId1: string = SmsRepository.createPrivateChatId([requestData.to, requestData.from]);
      let partialId2: string;
      if (requestData?.to_user_uuid && userData.userUuid) {
        partialId2 = SmsRepository.createPrivateChatId([requestData?.to_user_uuid, userData.userUuid]);
      } else {
        partialId2 = requestData?.to_user_uuid || userData.userUuid || "";
      }
      const chatId = `${partialId1}_${partialId2}`;
      const smsRate: number = requestData?.sms_rate ? requestData?.sms_rate : 0.03;
      const calculateSegments = await CommonHelper.calculateSegments(requestData?.text);
      const messageCost = Number(calculateSegments?.segments) * smsRate;
      const messageType = requestData?.isMMS ? "mms" : "sms";
      const mediaUrl = messageType === "mms" ? requestData?.filename || null : null;
      const securityPayload = {
        provider: "DIDWW",
        to: requestData?.to,
        from: requestData?.from,
        destination_country: destinationCountry,
        message_type: messageType,
        message_segments: calculateSegments?.segments,
      };

      const outboundSecurityContext = await this.enforceOutboundSecurity(userData, "sms_active", securityPayload);

      // const requestParams = qs.stringify({
      //     to: await CommonHelper.removePlusPrefix(requestData.to),
      //     from: await CommonHelper.removePlusPrefix(requestData.from),
      //     content: requestData?.text
      // });
      // const url = `${secret.SMS_SERVICE_API_URL}?${requestParams}`;
      // // const url = `http://65.109.144.158:5664?${requestParams}`;

      // console.log("urllll", url)

      const checkTextMsg: { badWord: boolean; text: string | null } =
        await CommonHelper.checkGoodAndBadWord(requestData);

      let didwwPayload: Array<Record<string, any>> | null = null;
      if (!checkTextMsg.badWord) {
        didwwPayload = [
          {
            ApiToken: secret.SMS_SERVICE_API_SECRET,
            SourceAddress: await CommonHelper.removePlusPrefix(requestData.from),
            DestinationAddress: await CommonHelper.removePlusPrefix(requestData.to),
            MessageText: requestData.text,
            MessageType: 1,
            MessageEncoding: 1,
            // callBackUrl: `${secret.MAIN_API_URL}/webhook/sms/inbound-sms`
            CallBackUrl: `${secret.MAIN_API_URL}/sms/webhook`,
          },
        ];
      }

      // Prepare the data to insert or update
      await DidSmsListModel.findOneAndUpdate(
        { chatId },
        {
          $set: {
            "metaData.lastMessage": checkTextMsg.badWord ? checkTextMsg.text : requestData.text,
            "metaData.timestamp": new Date().toISOString(),
            toContactId: requestData?.to_contact_id,
            toContactName: requestData?.to_contact_name?.trim() || null,
          },
          $setOnInsert: {
            to: requestData.to,
            from: requestData.from,
            text: checkTextMsg.badWord ? checkTextMsg.text : requestData.text,
            chatId,
            users: [requestData?.to_user_uuid, userData.userUuid],
            userDetails,
            destinationCountry,
            "metaData.direction": "Outbound",
            "metaData.messageType": messageType,
            fromContactId: userData?.userUuid,
            fromContactName: userData?.userFromName,
          },
        },
        { new: true, upsert: true },
      );

      let formattedPhoneObj = await CommonHelper.sanitizePhoneNumber(requestData.to);
      const checkReceiverExist = await ContactModel.findOne({
        $or: [{ phone: requestData.to }, { phone: formattedPhoneObj?.phoneNumber }],
      });

      let receiverName =
        checkReceiverExist?.firstName && checkReceiverExist?.lastName
          ? `${checkReceiverExist?.firstName} ${checkReceiverExist?.lastName}`
          : null;

      const dataToInsert: any = {
        direction: "Outbound",
        message: checkTextMsg.badWord ? checkTextMsg.text : requestData.text,
        chatId: chatId,
        messageMimeType: messageType,
        mediaUrl,
        ...(checkTextMsg.badWord && {
          dlrStatus: "Failed",
        }),
        fromName: receiverName ? userData.userFromName : requestData.from,
        fromProfilePic: checkReceiverExist?.contactPic,
        userUuid: userData.userUuid,
        senderId: userData.userUuid,
        companyId: userData.companyUuid,
        messageId: null,
        messageCost: checkTextMsg.badWord ? 0 : messageCost,
        messageSegments: calculateSegments?.segments,
        chargedSegments: checkTextMsg.badWord ? 0 : calculateSegments?.segments,
        userDetails,
        destinationCountry,
        dlrStatus: checkTextMsg.badWord ? "Failed" : "Pending",
        status: checkTextMsg.badWord ? "Failed" : "Queued",
        raw_response: checkTextMsg.badWord ? { status: "Failed", reason: "Blocked by content filter" } : null,
      };

      let free_sms_used: any;
      if (!checkTextMsg.badWord && requestData?.is_message_free == true) {
        if (Number(requestData?.sms_free) >= Number(calculateSegments?.segments)) {
          dataToInsert.messageCost = 0.0;
          free_sms_used = Number(calculateSegments?.segments);
        } else {
          let chargedSegments = Number(calculateSegments?.segments) - Number(requestData?.sms_free);
          dataToInsert.messageCost = messageCost;
          dataToInsert.chargedSegments = chargedSegments;
          free_sms_used = Number(calculateSegments?.segments) - Number(chargedSegments);
        }
      }

      dataToInsert.free_sms_used = free_sms_used;

      const DidMessage = new DidMessageListModel(dataToInsert);
      const DidMessageData: any = await DidMessage.save();
      const responseObject = DidMessageData.toObject();
      responseObject.free_sms_used = free_sms_used;

      if (didwwPayload) {
        setImmediate(() => {
          SmsRepository.processQueuedDidwwSms({
            queuedMessageId: DidMessageData?._id,
            didwwPayload,
            chatId,
            requestData,
            userData,
            userDetails,
            destinationCountry,
            calculateSegments,
          }).catch((error: any) => {
            console.error("SmsRepository.sendSmsByDidww queued DIDWW send failed:", error);
          });
        });

        await this.recordOutboundSecuritySignal(outboundSecurityContext);
      }

      return responseObject;
    } catch (error: any) {
      console.error(" SmsRepository.ts:232 ~ sendSmsByDidww", error);
      if (error instanceof HttpException || typeof error?.status === "number") {
        throw error;
      }
      await this.emitSmsFailureAlert({
        userUuid: userData?.userUuid,
        companyUuid: userData?.companyUuid,
        payload: {
          provider: "DIDWW",
          to: requestData?.to,
          from: requestData?.from,
          reason: error?.message || "sendSmsByDidww failed",
        },
      });
      throw new HttpException(422, `${error?.message}`);
    }
  }

  private static async processQueuedDidwwSms({
    queuedMessageId,
    didwwPayload,
    chatId,
    requestData,
    userData,
    userDetails,
    destinationCountry,
    calculateSegments,
  }: {
    queuedMessageId: any;
    didwwPayload: Array<Record<string, any>>;
    chatId: string;
    requestData: ISmsRequest;
    userData: IUser;
    userDetails: any;
    destinationCountry: any;
    calculateSegments: any;
  }): Promise<void> {
    const saveFailureLog = async (status: string, rawResponse: any, messageId: string | null = null) => {
      const failedLog = new SmsLogModel({
        to: requestData.to,
        from: requestData.from,
        direction: "Outbound",
        message: requestData.text,
        chatId,
        userUuid: userData.userUuid,
        senderId: userData.userUuid,
        companyId: userData.companyUuid,
        messageId,
        messageCost: 0,
        messageSegments: calculateSegments?.segments,
        chargedSegments: 0,
        userDetails,
        destinationCountry,
        provider: "DIDWW",
        dlrStatus: status,
        status,
        raw_response: rawResponse,
      });

      await failedLog.save();
    };

    try {
      const response = await axios.post(secret.SMS_SERVICE_API_URL!, didwwPayload, {
        httpsAgent: didwwHttpsAgent,
        headers: {
          "Content-Type": "application/json",
        },
      });

      console.log("SmsRepository ~ processQueuedDidwwSms ~ response?.data:", response?.data);
      const providerResponse = response?.data?.[0] ?? response?.data;
      const providerStatus = response?.data?.[0]?.Status || "Sent";
      const providerMessageId = response?.data?.[0]?.MessageId || null;

      await DidMessageListModel.findByIdAndUpdate(
        queuedMessageId,
        {
          $set: {
            messageId: providerMessageId,
            dlrStatus: providerStatus,
            status: providerStatus,
            raw_response: providerResponse,
          },
        },
        { new: true },
      );

      if (providerStatus !== "Success") {
        await saveFailureLog(providerStatus || "Failed", providerResponse, providerMessageId);
        await this.emitSmsFailureAlert({
          userUuid: userData?.userUuid,
          companyUuid: userData?.companyUuid,
          payload: {
            provider: "DIDWW",
            to: requestData?.to,
            from: requestData?.from,
            provider_status: providerStatus || "Failed",
            provider_message_id: providerMessageId,
            raw_response: providerResponse,
          },
        });
      }
    } catch (error: any) {
      console.error("SmsRepository ~ processQueuedDidwwSms ~ error:", error);
      const rawResponse = axios.isAxiosError(error)
        ? (error.response?.data ?? {
            message: error.message,
            code: error.code,
          })
        : {
            message: error?.message || "Unknown DIDWW send error",
          };

      await DidMessageListModel.findByIdAndUpdate(
        queuedMessageId,
        {
          $set: {
            dlrStatus: "Failed",
            status: "Failed",
            raw_response: rawResponse,
          },
        },
        { new: true },
      );

      await saveFailureLog("Failed", rawResponse, null);
      await this.emitSmsFailureAlert({
        userUuid: userData?.userUuid,
        companyUuid: userData?.companyUuid,
        payload: {
          provider: "DIDWW",
          to: requestData?.to,
          from: requestData?.from,
          provider_status: "Failed",
          reason: error?.message || "DIDWW queue send failed",
          raw_response: rawResponse,
        },
      });
      throw error;
    }
  }

  public static async sendSmsByDidwwLegacy(requestData: ISmsRequest, userData: IUser): Promise<any> {
    try {
      const serverIp = CommonHelper.getServerIp();
      console.log("📡 Server Outbound IP:", serverIp);

      const userDetails = requestData?.user_details;
      const destinationCountry = requestData?.destination_country;
      const partialId1: string = SmsRepository.createPrivateChatId([requestData.to, requestData.from]);
      let partialId2: string;
      if (requestData?.to_user_uuid && userData.userUuid) {
        partialId2 = SmsRepository.createPrivateChatId([requestData?.to_user_uuid, userData.userUuid]);
      } else {
        partialId2 = requestData?.to_user_uuid || userData.userUuid || "";
      }
      const chatId = `${partialId1}_${partialId2}`;
      const smsRate: number = requestData?.sms_rate ? requestData?.sms_rate : 0.03;
      const calculateSegments = await CommonHelper.calculateSegments(requestData?.text);
      const messageCost = Number(calculateSegments?.segments) * smsRate;
      const messageType = requestData?.isMMS ? "mms" : "sms";
      const mediaUrl = messageType === "mms" ? requestData?.filename || null : null;
      const securityPayload = {
        provider: "TELNYX",
        to: requestData?.to,
        from: requestData?.from,
        message_type: messageType,
        message_segments: calculateSegments?.segments,
      };

      const outboundSecurityContext = await this.enforceOutboundSecurity(userData, "sms_active", securityPayload);

      // const requestParams = qs.stringify({
      //     to: await CommonHelper.removePlusPrefix(requestData.to),
      //     from: await CommonHelper.removePlusPrefix(requestData.from),
      //     content: requestData?.text
      // });
      // const url = `${secret.SMS_SERVICE_API_URL}?${requestParams}`;
      // // const url = `http://65.109.144.158:5664?${requestParams}`;

      // console.log("urllll", url)

      const checkTextMsg: { badWord: boolean; text: string | null } =
        await CommonHelper.checkGoodAndBadWord(requestData);

      let response: any = { data: [{ MessageId: null, Status: "Success" }] };
      if (!checkTextMsg.badWord) {
        const payload = [
          {
            ApiToken: secret.SMS_SERVICE_API_SECRET,
            SourceAddress: await CommonHelper.removePlusPrefix(requestData.from),
            DestinationAddress: await CommonHelper.removePlusPrefix(requestData.to),
            MessageText: requestData.text,
            MessageType: 1,
            MessageEncoding: 1,
            // callBackUrl: `${secret.MAIN_API_URL}/webhook/sms/inbound-sms`
            CallBackUrl: `${secret.MAIN_API_URL}/sms/webhook`,
          },
        ];

        response = await axios.post(secret.SMS_SERVICE_API_URL!, payload, {
          httpsAgent: didwwHttpsAgent,
          headers: {
            "Content-Type": "application/json",
          },
        });
      }
      const messageId = response?.data[0]?.MessageId;
      if (response?.data[0]?.Status !== "Success") {
        const failedLog = new SmsLogModel({
          to: requestData.to,
          from: requestData.from,
          direction: "Outbound",
          message: checkTextMsg.badWord ? checkTextMsg.text : requestData.text,
          chatId: chatId,
          userUuid: userData.userUuid,
          senderId: userData.userUuid,
          companyId: userData.companyUuid,
          messageId: null,
          messageCost: 0,
          messageSegments: calculateSegments?.segments,
          chargedSegments: 0,
          userDetails,
          destinationCountry,
          provider: "DIDWW",
          dlrStatus: response?.data[0]?.Status || "Failed",
          status: response?.data[0]?.Status || "Failed",
          raw_response: response?.data?.[0] ?? response?.data,
        });

        const failedMessage = new DidMessageListModel({
          direction: "Outbound",
          message: checkTextMsg.badWord ? checkTextMsg.text : requestData.text,
          chatId: chatId,
          messageMimeType: messageType,
          mediaUrl,
          fromName: requestData.from,
          userUuid: userData.userUuid,
          senderId: userData.userUuid,
          companyId: userData.companyUuid,
          messageId: null,
          messageCost: 0,
          messageSegments: calculateSegments?.segments,
          chargedSegments: 0,
          userDetails,
          destinationCountry,
          dlrStatus: response?.data[0]?.Status || "Failed",
          status: response?.data[0]?.Status || "Failed",
          raw_response: response?.data?.[0] ?? response?.data,
        });

        await Promise.all([failedLog.save(), failedMessage.save()]);
        throw new HttpException(422, `SMS sending failed`);
      }

      // Prepare the data to insert or update
      await DidSmsListModel.findOneAndUpdate(
        { chatId },
        {
          $set: {
            "metaData.lastMessage": checkTextMsg.badWord ? checkTextMsg.text : requestData.text,
            "metaData.timestamp": new Date().toISOString(),
            toContactId: requestData?.to_contact_id,
            toContactName: requestData?.to_contact_name?.trim() || null,
          },
          $setOnInsert: {
            to: requestData.to,
            from: requestData.from,
            text: checkTextMsg.badWord ? checkTextMsg.text : requestData.text,
            chatId,
            users: [requestData?.to_user_uuid, userData.userUuid],
            userDetails,
            destinationCountry,
            "metaData.direction": "Outbound",
            "metaData.messageType": messageType,
            fromContactId: userData?.userUuid,
            fromContactName: userData?.userFromName,
          },
        },
        { new: true, upsert: true },
      );

      let formattedPhoneObj = await CommonHelper.sanitizePhoneNumber(requestData.to);
      const checkReceiverExist = await ContactModel.findOne({
        $or: [{ phone: requestData.to }, { phone: formattedPhoneObj?.phoneNumber }],
      });

      let receiverName =
        checkReceiverExist?.firstName && checkReceiverExist?.lastName
          ? `${checkReceiverExist?.firstName} ${checkReceiverExist?.lastName}`
          : null;

      const dataToInsert: any = {
        direction: "Outbound",
        message: checkTextMsg.badWord ? checkTextMsg.text : requestData.text,
        chatId: chatId,
        messageMimeType: messageType,
        mediaUrl,
        ...(checkTextMsg.badWord && {
          dlrStatus: "Failed",
        }),
        fromName: receiverName ? userData.userFromName : requestData.from,
        fromProfilePic: checkReceiverExist?.contactPic,
        userUuid: userData.userUuid,
        senderId: userData.userUuid,
        companyId: userData.companyUuid,
        messageId: messageId,
        messageCost: messageCost,
        messageSegments: calculateSegments?.segments,
        chargedSegments: calculateSegments?.segments,
        userDetails,
        destinationCountry,
        dlrStatus: response?.data[0]?.Status || "Sent",
        status: response?.data[0]?.Status || "Sent",
      };

      let free_sms_used: any;
      if (requestData?.is_message_free == true) {
        if (Number(requestData?.sms_free) >= Number(calculateSegments?.segments)) {
          dataToInsert.messageCost = 0.0;
          free_sms_used = Number(calculateSegments?.segments);
        } else {
          let chargedSegments = Number(calculateSegments?.segments) - Number(requestData?.sms_free);
          dataToInsert.messageCost = messageCost;
          dataToInsert.chargedSegments = chargedSegments;
          free_sms_used = Number(calculateSegments?.segments) - Number(chargedSegments);
        }
      }

      dataToInsert.free_sms_used = free_sms_used;

      const DidMessage = new DidMessageListModel(dataToInsert);
      const DidMessageData: any = await DidMessage.save();
      const responseObject = DidMessageData.toObject();
      responseObject.free_sms_used = free_sms_used;

      await this.recordOutboundSecuritySignal(outboundSecurityContext);

      return responseObject;
    } catch (error: any) {
      console.error(" SmsRepository.ts:232 ~ sendSmsByDidww", error);
      if (error instanceof HttpException || typeof error?.status === "number") {
        throw error;
      }
      throw new HttpException(422, `${error?.message}`);
    }
  }

  public static async sendSmsByTelnyx(requestData: ISmsRequest, userData: IUser): Promise<any> {
    try {
      // Same STOP guard as the DIDWW path.
      if (await isOptedOut(requestData?.from, requestData?.to)) {
        throw new Error("Recipient has opted out of messages (STOP). Message not sent.");
      }
      const partialId1: string = SmsRepository.createPrivateChatId([requestData.to, requestData.from]);
      let partialId2: string;
      if (requestData?.to_user_uuid && userData.userUuid) {
        partialId2 = SmsRepository.createPrivateChatId([requestData?.to_user_uuid, userData.userUuid]);
      } else {
        partialId2 = requestData?.to_user_uuid || userData.userUuid || "";
      }
      const chatId = `${partialId1}_${partialId2}`;
      const smsRate: number = requestData?.sms_rate ? requestData?.sms_rate : 0.03;
      const calculateSegments = await CommonHelper.calculateSegments(requestData?.text);
      const messageCost = Number(calculateSegments?.segments) * smsRate;
      const messageType = requestData?.isMMS ? "mms" : "sms";
      const mediaUrl = messageType === "mms" ? requestData?.filename || null : null;
      const securityPayload = {
        provider: "TELNYX",
        to: requestData?.to,
        from: requestData?.from,
        message_type: messageType,
        message_segments: calculateSegments?.segments,
      };

      const outboundSecurityContext = await this.enforceOutboundSecurity(userData, "sms_active", securityPayload);

      /* SMS SEND SERVICE (Start) */
      const response = await telnyx.messages.create({
        from: requestData?.from,
        to: requestData?.to,
        text: requestData?.text,
        messaging_profile_id: `${secret.TELNYX_SMS_PROFILE_ID}`,
        webhook_url: `${secret.MAIN_API_URL}/webhook/sms/inbound-sms`,
        webhook_failover_url: `${secret.MAIN_API_URL}/webhook/sms/inbound-sms-failover`,
        use_profile_webhooks: true,
        media_urls: requestData?.isMMS ? [requestData?.mediaUrl] : undefined,
      });

      const messageId = response?.data?.id ? response?.data?.id : 0;
      /* SMS SEND SERVICE (End) */

      // Prepare the data to insert or update
      const dataToUpsert = {
        to: requestData.to,
        from: requestData.from,
        text: requestData.text,
        chatId: chatId,
        users: [requestData?.to_user_uuid, userData.userUuid],
        metaData: {
          lastMessage: requestData.text,
          direction: "Outbound",
          timestamp: new Date().toISOString(), // Use current timestamp
          messageType: messageType,
        },
      };
      const existingChat = await DidSmsListModel.findOne({
        chatId,
      });
      if (existingChat === null) {
        const newChat = new DidSmsListModel(dataToUpsert);
        await newChat.save();
      } else {
        const updatedChat = await DidSmsListModel.findOneAndUpdate(
          {
            chatId,
          },
          {
            $set: {
              "metaData.lastMessage": requestData.text,
              "metaData.timestamp": new Date().toISOString(),
            },
          },
          {
            new: true,
          },
        );
      }

      const dataToInsert = {
        direction: "Outbound",
        message: requestData.text,
        chatId: chatId,
        messageMimeType: messageType,
        mediaUrl,
        userUuid: userData.userUuid,
        senderId: userData.userUuid,
        companyId: userData.companyUuid,
        messageId: messageId,
        messageCost: messageCost,
        messageSegments: calculateSegments?.segments,
      };
      const DidMessage = new DidMessageListModel(dataToInsert);
      const DidMessageData = await DidMessage.save();

      await this.recordOutboundSecuritySignal(outboundSecurityContext);

      return DidMessageData;
    } catch (error: any) {
      if (error instanceof HttpException || typeof error?.status === "number") {
        throw error;
      }
      await this.emitSmsFailureAlert({
        userUuid: userData?.userUuid,
        companyUuid: userData?.companyUuid,
        payload: {
          provider: "TELNYX",
          to: requestData?.to,
          from: requestData?.from,
          reason: error?.message || "sendSmsByTelnyx failed",
        },
      });
      throw new HttpException(422, `${error?.message}`);
      // if (axios.isAxiosError(error)) {
      //     throw new HttpException(422, `${error.response?.data}`);
      // } else {
      //     throw new HttpException(422, `${error?.message}`);
      // }
    }
  }

  public static async smsCompanyList(requestData: any, userData: any): Promise<object> {
    try {
      const companyCounts = await DidMessageListModel.aggregate([
        {
          $group: {
            _id: "$companyId",
            total_records: { $sum: 1 },
          },
        },
        {
          $project: {
            _id: 0,
            company_uuid: "$_id",
            total_records: 1,
          },
        },
      ]);

      return companyCounts;
    } catch (error) {
      throw new HttpException(422, `${error?.message}`);
    }
  }
  public static async sendOTP(requestData: ISmsRequest, userData: IUser): Promise<any> {
    try {
      const { to, text } = requestData;
      if (!to || !text) {
        throw new HttpException(400, "Missing required fields: to or text");
      }
      // ✅ Load credentials from env
      const apiKey = `${secret.SMS_SERVICE_API_SECRET}`;
      const sender = `${secret.SMS_SERVICE_SENDER_ID}` || "SENDERID";

      if (!apiKey) {
        throw new HttpException(500, "SMSLocal API key is missing");
      }

      console.log("apiKey", apiKey);

      const requestParams = qs.stringify({
        to: await CommonHelper.removePlusPrefix(requestData.to),
        from: await CommonHelper.removePlusPrefix(sender),
        content: requestData?.text,
      });

      const url = `${secret.SMS_SERVICE_API_URL}`;
      console.log("urllll", url);

      const agent = new https.Agent({
        family: 4, // 👈 force IPv4
      });

      const payload = [
        {
          ApiToken: secret.SMS_SERVICE_API_SECRET,
          SourceAddress: await CommonHelper.removePlusPrefix(requestData.from),
          DestinationAddress: await CommonHelper.removePlusPrefix(requestData.to),
          MessageText: requestData.text,
          MessageType: 1,
          MessageEncoding: 1,
          // callBackUrl: `${secret.MAIN_API_URL}/webhook/sms/inbound-sms`
          callBackUrl: `${secret.MAIN_API_URL}/sms/webhook`,
        },
      ];

      const response = await axios.post(url, payload, {
        headers: {
          token: `${apiKey}`,
          "Content-Type": "application/json",
        },
      });

      console.log("serverip", CommonHelper.getServerIp());

      return {
        success: true,
        message: "OTP sent successfully",
        data: response.data,
      };
    } catch (error: any) {
      console.error("Error sending OTP via SMSLocal:", error);
      throw new HttpException(422, error?.message || "Failed to send OTP");
    }
  }

  public static async verifyOTP(requestData: any, userData: IUser): Promise<any> {
    try {
      const { messageId } = requestData;
      if (!messageId) {
        throw new HttpException(400, "Message ID is required for verification");
      }

      const apiKey = `${secret.SMS_SERVICE_API_SECRET}`;
      if (!apiKey) {
        throw new HttpException(500, "SMSLocal API key is missing");
      }

      // ✅ DLR API endpoint (check delivery status)
      const url = `${secret.SMS_SERVICE_DLR_URL}?messageid=${messageId}`;

      const response = await axios.get(url, {
        headers: {
          token: apiKey,
          "Content-Type": "application/json",
        },
      });

      const result = Array.isArray(response.data) ? response.data[0] : null;

      if (!result) {
        throw new HttpException(404, "No delivery report found for this message ID");
      }

      return {
        success: true,
        messageId: result.messageid,
        status: result.status,
        time: result.time,
      };
    } catch (error: any) {
      console.error("Error verifying OTP via SMSLocal:", error);
      throw new HttpException(422, error?.message || "Failed to verify OTP");
    }
  }

  public static async sendSmsByOmni(
    requestData: ISmsOmniRequest,
    userData: IUser,
    aiGeneratedMsg: boolean = false,
  ): Promise<any> {
    try {
      let from: string;
      let to: string;
      let phoneNumberId: string;
      let data: object;
      let URL: string;
      let ACCESS_TOKEN: string;
      let messageId: string;

      // ---------------- WHATSAPP ----------------
      if (requestData?.type === "whatsapp") {
        console.log("DEBUG entering whatsapp block");

        from = await CommonHelper.ensurePlusPrefix(requestData?.from);
        to = await CommonHelper.ensurePlusPrefix(requestData?.to);

        phoneNumberId = requestData?.phone_number_id || "590760914122411";
        URL = `${secret.GRAPH_API_URL}/${requestData?.number_app_id}/messages`;
        ACCESS_TOKEN = `Bearer ${requestData?.token}`;

        console.log({ from, to, phoneNumberId, URL });

        if (requestData?.text) {
          data = {
            messaging_product: requestData?.type,
            recipient_type: "individual",
            to,
            type: "text",
            text: { body: requestData?.text },
          };
        } else {
          data = {
            messaging_product: requestData?.type,
            to,
            type: "template",
            template: {
              name: requestData?.template_name,
              language: { code: "en" },
            },
          };
        }
      }

      // ---------------- FACEBOOK ----------------
      if (requestData?.type === "facebook") {
        from = requestData?.from;
        to = requestData?.to;

        URL = `${secret.GRAPH_API_URL}/${requestData?.number_app_id}/messages`;
        ACCESS_TOKEN = `Bearer ${requestData?.token}`;

        data = {
          recipient: { id: to },
          messaging_type: "RESPONSE",
          message: { text: requestData?.text },
        };
      }

      // ---------------- INSTAGRAM ----------------
      if (requestData?.type === "instagram") {
        from = requestData?.from;
        to = requestData?.to;

        URL = `${secret.INSTAGRAM_API_URL}/${requestData?.number_app_id}/messages`;
        ACCESS_TOKEN = `Bearer ${requestData?.token}`;

        data = {
          recipient: { id: to },
          messaging_type: "RESPONSE",
          message: { text: requestData?.text },
        };
      }

      // ---------------- TELEGRAM ----------------
      if (requestData?.type === "telegram") {
        console.log("DEBUG entering telegram block");

        from = requestData?.from;
        to = requestData?.to;

        URL = `${secret.TELEGRAM_API_URL}${requestData?.token}/sendMessage`;
        ACCESS_TOKEN = `Bearer ${requestData?.token}`;

        data = {
          chat_id: to,
          text: requestData?.text,
          parse_mode: "HTML",
        };
      }

      // ---------------- CHAT ID CREATION ----------------
      const partialId1 = SmsRepository.createPrivateChatId([to, from]);

      let safeUserUuid = typeof requestData?.user_uuid === "string" ? requestData.user_uuid.trim() : "";

      let safeSenderUuid = typeof userData?.userUuid === "string" ? userData.userUuid.trim() : "";
      let partialId2: string;
      partialId2 = safeUserUuid;
      const chatId = `${partialId1}_${partialId2}`;

      const outboundSecurityContext = await this.enforceOutboundSecurity(userData, "ai_active", {
        provider: requestData?.type || "OMNI",
        to,
        from,
        message_type: requestData?.type || "omni",
      });

      // ---------------- SEND MESSAGE ----------------
      try {
        const headers = {
          "Content-Type": "application/json",
          Authorization: ACCESS_TOKEN,
        };

        const response = await axios.post(URL, data, { headers });

        messageId =
          response?.data?.messages?.[0]?.id || response?.data?.message_id || response?.data?.result?.message_id || "0";
      } catch (err: any) {
        console.error("ERROR sending message:", err?.message);
      }

      // ---------------- UPSERT CHAT ----------------
      const dataToUpsert = {
        to,
        from,
        text: requestData?.text,
        chatId,
        users: [safeUserUuid, safeUserUuid],
        metaData: {
          lastMessage: requestData?.text || JSON.stringify(requestData?.components),
          direction: "Outbound",
          timestamp: new Date().toISOString(),
        },
      };

      const existingChat = await OmniDidList.findOne({ chatId });

      if (!existingChat) {
        await new OmniDidList(dataToUpsert).save();
      } else {
        console.log("DEBUG updating existing chat");
        await OmniDidList.findOneAndUpdate(
          { chatId },
          {
            $set: {
              "metaData.lastMessage": dataToUpsert.metaData.lastMessage,
              "metaData.timestamp": dataToUpsert.metaData.timestamp,
            },
          },
        );
      }

      // ---------------- MESSAGE INSERT ----------------
      const dataToInsert = {
        direction: "Outbound",
        message: dataToUpsert.metaData.lastMessage,
        chatId,
        aiGenerated: aiGeneratedMsg,
        messageMimeType: "sms",
        senderId: safeSenderUuid,
        messageId,
      };

      const omniChatList = new OmniChatList(dataToInsert);
      const omniMessage = await omniChatList.save();

      if (!messageId || messageId === "0") {
        await this.emitSmsFailureAlert({
          userUuid: safeSenderUuid || safeUserUuid || null,
          companyUuid: userData?.companyUuid,
          payload: {
            provider: requestData?.type || "OMNI",
            to,
            from,
            provider_status: "Failed",
            reason: "Outbound omni message did not return a provider message id",
          },
        });
      } else {
        await this.recordOutboundSecuritySignal(outboundSecurityContext);
      }

      return omniMessage;
    } catch (error: any) {
      console.error("FATAL ERROR sendSmsByOmni:", error);
      if (error instanceof HttpException || typeof error?.status === "number") {
        throw error;
      }
      await this.emitSmsFailureAlert({
        userUuid: userData?.userUuid,
        companyUuid: userData?.companyUuid,
        payload: {
          provider: requestData?.type || "OMNI",
          to: requestData?.to,
          from: requestData?.from,
          reason: error?.message || "sendSmsByOmni failed",
        },
      });
      throw new HttpException(422, error?.message);
    }
  }

  public static async sendSmsNotificationDidww(requestData: ISmsNotificationRequest): Promise<any> {
    try {
      const requestParams = qs.stringify({
        to: await CommonHelper.removePlusPrefix(requestData.to),
        from: await CommonHelper.removePlusPrefix(`${secret.SMS_NOTIFICATION_FROM} `),
        content: requestData?.body,
      });
      const url = `${secret.SMS_SERVICE_API_URL}?${requestParams} `;

      console.log("sendSmsNotificationDidww url ", url);

      const response = await axios.get(url, {
        headers: {
          token: `${secret.SMS_SERVICE_API_SECRET} `,
          "Content-Type": "application/json",
        },
      });

      console.log("sendSmsNotificationDidww response ", response);

      return response?.data[0]?.id;
    } catch (error) {
      console.log(`Send SMS notification error: ${error?.message} `);
    }
  }

  public static async sendSmsNotificationTelnyx(requestData: ISmsNotificationRequest): Promise<any> {
    try {
      const response = await telnyx.messages.create({
        to: await CommonHelper.ensurePlusPrefix(requestData.to),
        from: await CommonHelper.ensurePlusPrefix(`${secret.SMS_NOTIFICATION_FROM} `),
        text: requestData?.body,
        messaging_profile_id: `${secret.TELNYX_SMS_PROFILE_ID} `,
        webhook_url: `${secret.MAIN_API_URL} /webhook/sms / inbound - sms`,
        webhook_failover_url: `${secret.MAIN_API_URL} /webhook/sms / inbound - sms - failover`,
        use_profile_webhooks: true,
      });

      return response?.data?.id ? response?.data?.id : 0;
    } catch (error) {
      console.log(`Send SMS notification error: ${error?.message} `);
    }
  }

  // public static async didSmsList(requestData: any, userData: any): Promise<object> {
  //     try {
  //         const search = requestData?.search || "";
  //         const safeSearch = CommonHelper.escapeRegex(search);
  //         const matchStage: any = {
  //             $and: [
  //                 { users: { $in: [userData.userUuid] } },
  //                 {
  //                     $or: [
  //                         { from: requestData.did_number },
  //                         { to: requestData.did_number },
  //                     ],
  //                 },
  //             ]
  //         };

  //         if (safeSearch) {
  //             matchStage.$and.push({
  //                 $or: [
  //                     { from: { $regex: safeSearch, $options: "i" } },
  //                     { to: { $regex: safeSearch, $options: "i" } },
  //                 ]
  //             });
  //         }

  //         const chats: any = await DidSmsListModel.find(matchStage).sort({ "metaData.timestamp": "descending" }).lean();

  //         for (let chat of chats) {
  //             let contactName: string;
  //             let formattedPhoneObj = await CommonHelper.sanitizePhoneNumber(chat?.to);

  //             const checkReceiverExist = await ContactModel.findOne({
  //                 $or: [
  //                     { phone: chat?.to },
  //                     { phone: formattedPhoneObj?.phoneNumber }
  //                 ]
  //             });

  //             if (checkReceiverExist) {
  //                 contactName = `${checkReceiverExist?.firstName} ${checkReceiverExist?.lastName} `;
  //             } else {
  //                 contactName = "Unknown";
  //             }
  //             chat.name = contactName
  //             chat.contactPic = checkReceiverExist?.contactPic || null
  //         }

  //         return chats;
  //     } catch (error) {
  //         throw new HttpException(422, `${error?.message} `);
  //     }
  // }

  public static async didSmsList(requestData: any, userData: IUser): Promise<object> {
    try {
      const search = requestData?.search || "";
      const safeSearch = CommonHelper.escapeRegex(search);

      // -------------------------
      // 1. CHAT PIPELINE
      // -------------------------
      const pipeline: any[] = [
        {
          $match: {
            users: { $in: [userData.userUuid] },
            $or: [{ from: requestData.did_number }, { to: requestData.did_number }],
          },
        },
        {
          $addFields: {
            participantPhone: {
              $cond: [{ $eq: ["$to", requestData.did_number] }, "$from", "$to"],
            },
            participantUuid: {
              $arrayElemAt: [
                {
                  $filter: {
                    input: "$users",
                    as: "user",
                    cond: { $ne: ["$$user", userData.userUuid] },
                  },
                },
                0,
              ],
            },
          },
        },
        {
          $lookup: {
            from: "contacts",
            let: { phone: "$participantPhone" },
            pipeline: [
              {
                $match: {
                  $expr: { $eq: ["$phone", "$$phone"] },
                },
              },
              {
                $project: {
                  _id: 0,
                  phone: 1,
                  firstName: 1,
                  lastName: 1,
                  contactPic: 1,
                },
              },
            ],
            as: "contact",
          },
        },
        {
          $unwind: { path: "$contact", preserveNullAndEmptyArrays: true },
        },
      ];

      // -------------------------
      // 2. SEARCH FILTER (CHAT)
      // -------------------------
      if (safeSearch) {
        pipeline.push({
          $match: {
            $or: [
              { to: { $regex: safeSearch, $options: "i" } },
              { from: { $regex: safeSearch, $options: "i" } },
              { participantPhone: { $regex: safeSearch, $options: "i" } },
              { "contact.phone": { $regex: safeSearch, $options: "i" } },
              { "contact.firstName": { $regex: safeSearch, $options: "i" } },
              { "contact.lastName": { $regex: safeSearch, $options: "i" } },
            ],
          },
        });
      }

      // -------------------------
      // 3. FINAL PROJECTION (CHAT)
      // -------------------------
      pipeline.push({
        $project: {
          to: 1,
          from: 1,
          chatId: 1,
          users: 1,
          metaData: 1,
          createdAt: 1,
          updatedAt: 1,
          participantPhone: 1,
          participantUuid: 1,
          toContactId: 1,
          toContactName: 1,
          phone: "$contact.phone",
          name: {
            $trim: {
              input: {
                $concat: [{ $ifNull: ["$contact.firstName", ""] }, " ", { $ifNull: ["$contact.lastName", ""] }],
              },
            },
          },
          contactPic: "$contact.contactPic",
        },
      });

      const chats: any[] = await DidSmsListModel.aggregate(pipeline);

      // -------------------------
      // 4. EXTRACT PHONES (DEDUP)
      // -------------------------
      const chatPhones = chats.map((c) => c.participantPhone).filter(Boolean);

      // -------------------------
      // 5. CONTACT QUERY (EXCLUDE EXISTING)
      // -------------------------
      let contacts: any[] = [];

      if (safeSearch) {
        contacts = await ContactModel.aggregate([
          {
            $match: {
              $and: [
                {
                  $or: [
                    { phone: { $regex: safeSearch, $options: "i" } },
                    { firstName: { $regex: safeSearch, $options: "i" } },
                    { lastName: { $regex: safeSearch, $options: "i" } },
                  ],
                },
                {
                  phone: { $nin: chatPhones },
                  companyId: userData?.companyUuid,
                },
              ],
            },
          },
          {
            $project: {
              _id: 0,
              uuid: 1,
              phone: 1,
              name: {
                $trim: {
                  input: {
                    $concat: [{ $ifNull: ["$firstName", ""] }, " ", { $ifNull: ["$lastName", ""] }],
                  },
                },
              },
              contactPic: 1,
            },
          },
        ]);
      }

      // -------------------------
      // 6. FINAL MERGE + SORT
      // -------------------------
      const getSortTime = (item: any): number => {
        const rawDate = item?.createdAt;
        if (!rawDate) return 0;

        const parsedDate = new Date(rawDate);
        return isValidDate(parsedDate) ? parsedDate.getTime() : 0;
      };

      const mergedResults = [...chats, ...contacts].sort((a, b) => getSortTime(b) - getSortTime(a));

      return mergedResults;
    } catch (error: any) {
      throw new HttpException(422, `${error?.message}`);
    }
  }

  public static async didOmniSmsList(requestData: any, userData: any): Promise<object> {
    try {
      const chats = await OmniDidList.find({
        $and: [
          {
            // users: {
            //     $in: userData.userUuid
            // }
          },
          {
            $or: [
              {
                from: requestData.did_number,
              },
              {
                to: requestData.did_number,
              },
            ],
          },
        ],
      }).sort([["metaData.timestamp", "descending"]]);
      return chats;
    } catch (error: any) {
      throw new HttpException(422, `${error?.message} `);
    }
  }

  public static async smsList(requestData: any, userData: any): Promise<object> {
    try {
      const page = requestData.page || 1;
      const limit = requestData.limit || 10;
      const sort = requestData?.sort
        ? requestData?.sort
        : {
            key: "createdAt",
            desc: false,
          };
      const sortBy = sort?.key ? (sort?.key == "created_at" ? "createdAt" : sort?.key) : "createdAt";
      const sortOrder = sort?.desc === undefined ? "DESC" : sort?.desc ? "DESC" : "ASC";
      const sortObj: any = {
        [sortBy]: sortOrder === "ASC" ? 1 : -1,
      };

      let chatWhereCond = { chatId: requestData.chat_id };

      const chats = await DidMessageListModel.aggregate([
        { $match: chatWhereCond },
        { $sort: sortObj },
        { $skip: (page - 1) * limit },
        { $limit: limit },
      ]);
      const totalItems = await DidMessageListModel.countDocuments(chatWhereCond);
      const totalPages = Math.ceil(totalItems / limit);
      const response = {
        limit,
        currentPage: page,
        total: totalItems,
        totalPages,
        rows: chats,
      };
      return response;
    } catch (error: any) {
      throw new HttpException(422, `${error?.message} `);
    }
  }

  public static async smsListForAdmin(requestData: any, userData: any): Promise<object> {
    try {
      const page = requestData.page || 1;
      const limit = requestData.limit || 10;
      const sort = requestData?.sort || { key: "createdAt", desc: true };
      const sortBy = sort?.key ? (sort?.key == "created_at" ? "createdAt" : sort?.key) : "createdAt";
      const sortOrder = sort?.desc === undefined ? "DESC" : sort?.desc ? "DESC" : "ASC";
      const sortObj: any = {
        [sortBy]: sortOrder === "ASC" ? 1 : -1,
      };
      const search = requestData?.search || "";
      const safeSearch = CommonHelper.escapeRegex(search);
      const matchStage: any = {};

      // ✅ Global search (if search is provided)
      if (safeSearch) {
        matchStage.$or = [
          { from: { $regex: safeSearch, $options: "i" } },
          { to: { $regex: safeSearch, $options: "i" } },
          { chatId: { $regex: safeSearch, $options: "i" } },
          { messageCost: { $regex: safeSearch, $options: "i" } },
          { "chatDetails.from": { $regex: safeSearch, $options: "i" } },
          { "chatDetails.to": { $regex: safeSearch, $options: "i" } },
        ];
      }

      const pipeline: any[] = [];

      // -------------------------------------
      // 1️⃣ If UUID exists → filter by user
      // -------------------------------------
      if (requestData?.uuid) {
        pipeline.push(
          {
            $lookup: {
              from: "did_sms_lists",
              let: { userUUID: requestData.uuid },
              pipeline: [
                {
                  $match: {
                    $expr: { $in: ["$$userUUID", "$users"] },
                  },
                },
              ],
              as: "sms_list",
            },
          },
          {
            $addFields: {
              matchedChatIds: {
                $map: {
                  input: "$sms_list",
                  as: "sms",
                  in: "$$sms.chatId",
                },
              },
            },
          },
          {
            $match: {
              $expr: { $in: ["$chatId", "$matchedChatIds"] },
            },
          },
          {
            $project: {
              sms_list: 0,
              matchedChatIds: 0,
            },
          },
        );
      }

      // -------------------------------------
      // 2️⃣ Lookup chat details (always)
      // -------------------------------------
      pipeline.push(
        {
          $lookup: {
            from: "did_sms_lists",
            let: { chatId: "$chatId" },
            pipeline: [
              {
                $match: {
                  $expr: { $eq: ["$$chatId", "$chatId"] },
                },
              },
            ],
            as: "chatDetails",
          },
        },
        {
          $unwind: {
            path: "$chatDetails",
            preserveNullAndEmptyArrays: true,
          },
        },
      );

      // -------------------------------------
      // 3️⃣ Apply global search → only if provided
      // -------------------------------------
      if (safeSearch) {
        pipeline.push({ $match: matchStage });
      }

      // -------------------------------------
      // 4️⃣ Sorting, pagination, grouping
      // -------------------------------------
      pipeline.push(
        { $sort: sortObj },
        {
          $facet: {
            data: [{ $skip: (page - 1) * limit }, { $limit: limit }],
            total: [{ $count: "count" }],
          },
        },
      );

      // -------------------------------------
      // Execute
      // -------------------------------------
      const result = await DidMessageListModel.aggregate(pipeline);

      const totalItems = result[0]?.total[0]?.count || 0;
      const totalPages = Math.ceil(totalItems / limit);

      return {
        limit,
        currentPage: page,
        totalItems,
        totalPages,
        rows: result[0]?.data || [],
      };
    } catch (error) {
      throw new HttpException(422, `${error?.message} `);
    }
  }

  public static async smsOmniList(requestData: any, userData: any): Promise<object> {
    try {
      const chats = await OmniChatList.find({
        chatId: requestData.chat_id,
      });
      return chats;
    } catch (error) {
      throw new HttpException(422, `${error?.message} `);
    }
  }

  static deleteSmsHistory = async (request: IDeleteSmsRequest, userData: IUser): Promise<object | boolean> => {
    try {
      let chat_ids = request?.chat_ids;
      const count = await DidSmsListModel.countDocuments({
        chatId: {
          $in: chat_ids,
        },
      });

      if (count != chat_ids.length) {
        throw new HttpException(422, `Invalid chat ID count: ${chat_ids.length - count} `);
      }

      await DidMessageListModel.deleteMany({
        chatId: {
          $in: chat_ids,
        },
      });
      await DidSmsListModel.deleteMany({
        chatId: {
          $in: chat_ids,
        },
      });
      return true;
    } catch (error) {
      throw new HttpException(422, `${error?.message} `);
    }
  };

  public static async overviewStats(request: IOverviewStatsRequest, userData: IUser): Promise<any> {
    try {
      const fromDate = new Date(request?.filter_date?.from);
      const toDate = new Date(request?.filter_date?.to);
      if (!isValidDate(fromDate) || !isValidDate(toDate)) {
        throw new HttpException(422, "Invalid date range");
      }
      toDate.setHours(23, 59, 59, 999);

      const totalSms = await DidMessageListModel.countDocuments({
        createdAt: {
          $gte: fromDate,
          $lte: toDate,
        },
        companyId: userData.companyUuid,
      });
      const inboundSms = await DidMessageListModel.countDocuments({
        createdAt: {
          $gte: fromDate,
          $lte: toDate,
        },
        direction: "Inbound",
        companyId: userData.companyUuid,
      });
      const outboundSms = await DidMessageListModel.countDocuments({
        createdAt: {
          $gte: fromDate,
          $lte: toDate,
        },
        direction: "Outbound",
        companyId: userData.companyUuid,
      });

      return {
        total_sms: totalSms,
        inbound_sms: inboundSms,
        outbound_sms: outboundSms,
      };
    } catch (error) {
      throw new HttpException(422, `${error?.message} `);
    }
  }

  //sms list admin
  static smsLogs = async (request: any, userData: IUser): Promise<object | boolean> => {
    try {
      const page = request.page || 1;
      const limit = request.limit || 10;
      const sort = request?.sort
        ? request?.sort
        : {
            key: "createdAt",
            desc: true,
          };
      const filters = request.filter;
      const sortBy = sort?.key ? (sort?.key == "created_at" ? "createdAt" : sort?.key) : "createdAt";
      const sortOrder = sort?.desc === undefined ? "DESC" : sort?.desc ? "DESC" : "ASC";
      const sortObj: any = {
        [sortBy]: sortOrder === "ASC" ? 1 : -1,
      };
      const search = request?.search || "";
      const safeSearch = CommonHelper.escapeRegex(search);

      let smsLogCond = { companyId: userData.companyUuid };
      // if (userData?.role !== 'ADMIN') {
      //     smsLogCond.userUuid =
      // }
      let messageCond: any = {};

      if (Array.isArray(filters) && filters.length > 0) {
        for (let filter of filters) {
          if (filter.key === "search" && filter.value) {
            const searchRegex = { $regex: filter.value, $options: "i" };

            messageCond.$or = [
              { message: searchRegex },
              { chatId: searchRegex },
              { direction: searchRegex },
              { userUuid: searchRegex },
              { senderId: searchRegex },
              { toName: searchRegex },
              { fromName: searchRegex },
              { companyId: searchRegex },
              { messageId: searchRegex },
              { destinationCountry: searchRegex },
              { status: searchRegex },
              { dlrStatus: searchRegex },
            ];
          } else if (filter.key === "date") {
            const fromDate = new Date(`${filter.value?.from}T00:00:00.000Z`);
            const toDate = new Date(`${filter.value?.to}T23:59:59.999Z`);

            if (filter.value?.from && filter.value?.to && isValidDate(fromDate) && isValidDate(toDate)) {
              smsLogCond["createdAt"] = {
                $gte: fromDate,
                $lte: toDate,
              };
            }
          } else {
            messageCond[filter.key] = { $regex: filter.value, $options: "i" };
          }
        }
      }

      if (safeSearch) {
        console.log("Applying global search with value:", safeSearch);

        const searchRegex = { $regex: safeSearch, $options: "i" };

        smsLogCond["$or"] = [
          { message: searchRegex },
          { chatId: searchRegex },
          { direction: searchRegex },
          { userUuid: searchRegex },
          { senderId: searchRegex },
          { toName: searchRegex },
          { fromName: searchRegex },
          { companyId: searchRegex },
          { messageId: searchRegex },
          { destinationCountry: searchRegex },
          { status: searchRegex },
          { dlrStatus: searchRegex },
        ];
      }

      const smsLogs = await DidMessageListModel.aggregate([
        {
          $match: smsLogCond,
        },
        {
          $lookup: {
            from: "did_sms_lists",
            let: { chatId: "$chatId" },
            pipeline: [
              {
                $match: {
                  $expr: { $eq: ["$chatId", "$$chatId"] },
                  ...messageCond,
                },
              },
            ],
            as: "messages",
          },
        },
        {
          $match: {
            messages: { $ne: [] },
          },
        },
        { $sort: sortObj },
        { $skip: (page - 1) * limit },
        { $limit: limit },
      ]);

      const totalItems = await DidMessageListModel.countDocuments(smsLogCond);
      const totalPages = Math.ceil(totalItems / limit);
      const response = {
        limit,
        currentPage: page,
        total: totalItems,
        totalPages,
        rows: smsLogs,
      };
      return response;
    } catch (error) {
      throw new HttpException(422, `${error?.message} `);
    }
  };

  public static async smsGraph(userData: IUser): Promise<any> {
    try {
      const dataAr: any[] = [];
      const now = moment();
      const weekStartDate = now.clone().startOf("week").format("YYYY-MM-DD 00:00:00");
      const weekEndDate = now.clone().startOf("week").add(6, "days").format("YYYY-MM-DD 23:59:59");

      const whereQuery = { companyId: userData.companyUuid };
      // const whereQuery = (Number(userData?.role) === 2) ? { companyId: userData.companyUuid, userId: userData?.userUuid } : { companyId: userData.companyUuid };

      const getSmsData = await DidMessageListModel.find({
        createdAt: {
          $gte: weekStartDate,
          $lte: weekEndDate,
        },
        ...whereQuery,
      });

      let totalSms = 0;
      let incomingSms = 0;
      let outgoingSms = 0;

      if (getSmsData && getSmsData?.length > 0) {
        for (const getSmsDataVal of getSmsData) {
          const createdAt = new Date(getSmsDataVal?.createdAt);
          const dayName = createdAt.toLocaleDateString("en-US", {
            weekday: "long",
          });

          const weekDayIndex: any = await this.checkDayIndex(dayName.toLowerCase());

          dataAr[weekDayIndex] ??= {
            inbound: [],
            outbound: [],
            all: [],
          };

          if (getSmsDataVal.direction === "Inbound") {
            dataAr[weekDayIndex].inbound.push(getSmsDataVal);
          }
          if (getSmsDataVal.direction === "Outbound") {
            dataAr[weekDayIndex].outbound.push(getSmsDataVal);
          }

          dataAr[weekDayIndex].all.push(getSmsDataVal);
        }
      }

      const weekData: any = {};
      for (const dayIndex in dataAr) {
        weekData[dayIndex] = {
          inbound: dataAr[dayIndex]["inbound"] ? dataAr[dayIndex]["inbound"].length : 0,
          outbound: dataAr[dayIndex]["outbound"] ? dataAr[dayIndex]["outbound"].length : 0,
          all: dataAr[dayIndex]["all"] ? dataAr[dayIndex]["all"].length : 0,
          day_index: parseInt(dayIndex),
        };
      }

      const finalWeekDataAr = [];
      for (let i = 0; i < 7; i++) {
        finalWeekDataAr[i] = weekData[i] || {
          inbound: 0,
          outbound: 0,
          all: 0,
          day_index: i,
        };

        totalSms += finalWeekDataAr[i];
        incomingSms += finalWeekDataAr[i].inbound;
        outgoingSms += finalWeekDataAr[i].outbound;
      }

      const dayLabels: string[] = [];
      for (let i = 0; i < 7; i++) {
        dayLabels.push(now.clone().startOf("week").add(i, "days").format("ddd, DD"));
      }

      return {
        title: `Weekly SMS Summary for ${now.startOf("week").format("MMM, YYYY")}`,
        data: {
          labels: dayLabels,
          datasets: [
            {
              label: "Incoming SMS",
              data: finalWeekDataAr.map((day) => day.inbound),
              backgroundColor: "#26C3F6",
            },
            {
              label: "Outgoing SMS",
              data: finalWeekDataAr.map((day) => day.outbound),
              backgroundColor: "#015023",
            },
          ],
        },
      };
    } catch (error) {
      throw new HttpException(422, `${error?.message} `);
    }
  }

  public static async integrateSocialMediaChannel(requestData: any, userData: IUser): Promise<boolean> {
    try {
      const { type, username, token } = requestData;
      if (type === "telegram") {
        let omniNumber = null;
        if (token.includes(":")) {
          omniNumber = token.split(":")[0];
        } else {
          console.log("Invalid Telegram token: missing ':'");
          throw new HttpException(422, `Invalid Telegram token`);
        }

        const channelExist = await OmaniChannel.findOne({
          where: { company_uuid: userData?.companyUuid, type: type },
        });

        if (channelExist) {
          await axios.post(`${secret.TELEGRAM_API_URL}${channelExist?.token}/deleteWebhook`, {
            drop_pending_updates: true,
          });

          await OmaniChannel.update(
            {
              name: type.charAt(0).toUpperCase() + type.slice(1),
              username: username,
              omni_number: omniNumber,
              type: type,
              number_app_id: omniNumber,
              token: token,
              channel_members: JSON.parse(
                `[{"email": "saif@capanicus.com", "domain": "1752738028554.mycountrymobile.com", "fullName": "Saif Umar", "userUuid": "f3730d3e-e4f8-47c6-86bc-81048f295760", "extension": "1000", "companyUuid": "0359c624-dff2-4ffc-9f1a-4e61141f774e"}, {"email": "pankaj.singh@capanicus.com", "domain": "1752738028554.mycountrymobile.com", "fullName": "Pankaj Singh", "userUuid": "60357236-8a57-4acc-bcfe-deb063176877", "extension": "1772", "companyUuid": "0359c624-dff2-4ffc-9f1a-4e61141f774e"}, {"email": "furkan@yopmail.com", "domain": "1753864080693.mycountrymobile.com", "fullName": "Mohammed Furkan", "userUuid": "0e620ea3-11b1-4cda-81f4-eefcf1efbb22", "extension": "1000", "companyUuid": "9230126f-a9e8-4351-871e-0d4c5dc2702b"}]`,
              ),
            },
            {
              where: { company_uuid: userData?.companyUuid, type: type },
            },
          );
        } else {
          await OmaniChannel.create({
            company_uuid: userData?.companyUuid,
            user_uuid: userData?.userUuid,
            created_by: userData?.userUuid,
            name: type.charAt(0).toUpperCase() + type.slice(1),
            username: username,
            omni_number: omniNumber,
            type: type,
            number_app_id: omniNumber,
            token: token,
            channel_members: JSON.parse(
              `[{"email": "saif@capanicus.com", "domain": "1752738028554.mycountrymobile.com", "fullName": "Saif Umar", "userUuid": "f3730d3e-e4f8-47c6-86bc-81048f295760", "extension": "1000", "companyUuid": "0359c624-dff2-4ffc-9f1a-4e61141f774e"}, {"email": "pankaj.singh@capanicus.com", "domain": "1752738028554.mycountrymobile.com", "fullName": "Pankaj Singh", "userUuid": "60357236-8a57-4acc-bcfe-deb063176877", "extension": "1772", "companyUuid": "0359c624-dff2-4ffc-9f1a-4e61141f774e"}, {"email": "furkan@yopmail.com", "domain": "1753864080693.mycountrymobile.com", "fullName": "Mohammed Furkan", "userUuid": "0e620ea3-11b1-4cda-81f4-eefcf1efbb22", "extension": "1000", "companyUuid": "9230126f-a9e8-4351-871e-0d4c5dc2702b"}]`,
            ),
          });
        }

        let URL: any = `${secret.TELEGRAM_API_URL}${token}/setWebhook?url=${secret.MAIN_API_URL}/webhook/inbound?serviceType=telegram:${omniNumber}`;

        try {
          await axios.post(
            URL,
            {},
            {
              headers: { "Content-Type": "application/json" },
            },
          );
        } catch (err: any) {
          console.log(err.message, "err.message");
          throw new HttpException(422, `${err?.message} `);
        }

        return true;
      }
    } catch (error) {
      throw new HttpException(422, `${error?.message} `);
    }
  }

  public static async omniChannelList(requestData: any, userData: IUser): Promise<object> {
    try {
      const getOmniChannelList = await OmaniChannel.findAll({
        where: { company_uuid: userData?.companyUuid },
      });
      return getOmniChannelList;
    } catch (error) {
      throw new HttpException(422, `${error?.message} `);
    }
  }

  /**
   * The one message that MUST go out after a STOP: the confirmation. Sent from
   * the number the customer texted, straight to the provider, and deliberately
   * NOT through sendSmsByDidww / sendSmsByTelnyx - those (correctly) refuse a
   * recipient who is now opted out, and this is the reply that tells them the
   * opt-out worked. Not billed to a user and not written to a chat: it is a
   * carrier-rule reply, not a conversation. Never throws - a failed
   * confirmation must not break storing the inbound message.
   */
  public static async sendKeywordReply(
    provider: "DIDWW" | "TELNYX",
    ourNumber: string,
    customerNumber: string,
    body: string,
  ): Promise<void> {
    try {
      if (provider === "TELNYX") {
        await telnyx.messages.create({
          from: await CommonHelper.ensurePlusPrefix(ourNumber),
          to: await CommonHelper.ensurePlusPrefix(customerNumber),
          text: body,
          messaging_profile_id: `${secret.TELNYX_SMS_PROFILE_ID}`,
        });
      } else {
        await axios.post(
          secret.SMS_SERVICE_API_URL!,
          [
            {
              ApiToken: secret.SMS_SERVICE_API_SECRET,
              SourceAddress: await CommonHelper.removePlusPrefix(ourNumber),
              DestinationAddress: await CommonHelper.removePlusPrefix(customerNumber),
              MessageText: body,
              MessageType: 1,
              MessageEncoding: 1,
            },
          ],
          { httpsAgent: didwwHttpsAgent, headers: { "Content-Type": "application/json" } },
        );
      }
      console.log(`[optout] ${provider} keyword reply sent from ${ourNumber} to ${customerNumber}`);
    } catch (error) {
      console.error(`[optout] ${provider} keyword reply FAILED from ${ourNumber} to ${customerNumber}:`, error?.message || error);
    }
  }

  public static async getInboundSmsByDidww(requestData: any, userData: IUser): Promise<object> {
    try {
      const responseData: any[] = [];
      let fromNumber = await CommonHelper.ensurePlusPrefix(requestData?.SMS_SRC_ADDR);
      let toNumber = await CommonHelper.ensurePlusPrefix(requestData?.SMS_DST_ADDR);
      let direction = "Inbound";
      let text = requestData?.SMS_TEXT;
      let to_user_uuid = requestData?.customData?.getUsersByExtensions?.[0]?.uuid;
      let from_user_uuid = requestData?.customData?.from_user_uuid;
      let from_user_name = requestData?.customData?.from_user_name;
      let from_user_profile = requestData?.customData?.from_user_profile;
      let to_user_name = `${requestData?.customData?.getUser?.first_name} ${requestData?.customData?.getUser?.last_name} `;
      let to_user_profile = requestData?.customData?.getUser?.profile;
      let messageId = requestData?.SMS_ID ? requestData?.SMS_ID : 0;
      const extensions: any[] = [requestData?.customData?.getUsersByExtensions[0]?.extension];

      // STOP / START / HELP: record the opt-out (or clear it) the moment the
      // customer texts the keyword, so the very next send is blocked, and send
      // the confirmation the rules require. Best effort - a failure here never
      // breaks storing the inbound message.
      const keyword = await handleInboundKeyword(
        toNumber,
        fromNumber,
        text,
        requestData?.customData?.getUser?.company_uuid || null,
      );
      if (keyword.reply) {
        await SmsRepository.sendKeywordReply("DIDWW", toNumber, fromNumber, keyword.reply);
      }
      const partialId1: string = SmsRepository.createPrivateChatId([toNumber, fromNumber]);
      let partialId2: string;
      if (to_user_uuid && from_user_uuid) {
        partialId2 = SmsRepository.createPrivateChatId([to_user_uuid, from_user_uuid]);
      } else {
        partialId2 = to_user_uuid || from_user_uuid || "";
      }
      const chatId = `${partialId1}_${partialId2} `;

      const dataToUpsert = {
        to: toNumber,
        from: fromNumber,
        text: text,
        chatId: chatId,
        users: [to_user_uuid, from_user_uuid],
        metaData: {
          lastMessage: text,
          direction: direction,
          timestamp: new Date().toISOString(), // Use current timestamp
        },
      };
      const existingChat = await DidSmsListModel.findOne({
        chatId,
      });
      if (existingChat === null) {
        const newChat = new DidSmsListModel(dataToUpsert);
        await newChat.save();
      } else {
        const updatedChat = await DidSmsListModel.findOneAndUpdate(
          {
            chatId,
          },
          {
            $set: {
              toUserName: to_user_name,
              fromUserName: from_user_name,
              fromUserProfile: from_user_profile,
              "metaData.lastMessage": text,
              "metaData.timestamp": new Date().toISOString(),
            },
          },
          {
            new: true,
          },
        );
      }

      let didMessageData: any;

      const checkDidMessageListModel = await DidMessageListModel.findOne({
        messageId: messageId,
      });
      let formattedPhoneObj = await CommonHelper.sanitizePhoneNumber(fromNumber);
      const checkReceiverExist = await ContactModel.findOne({
        $or: [{ phone: fromNumber }, { phone: formattedPhoneObj?.phoneNumber }],
      });
      let receiverName =
        checkReceiverExist?.firstName && checkReceiverExist?.lastName
          ? `${checkReceiverExist?.firstName} ${checkReceiverExist?.lastName} `
          : null;
      if (checkDidMessageListModel) {
        // update same message ID
        const updatedData = {
          direction: direction,
          message: text,
          chatId: chatId,
          messageMimeType: "sms",
          senderId: from_user_uuid || fromNumber,
          toName: to_user_name,
          toProfilePic: to_user_profile,
          fromName: receiverName,
          fromProfilePic: checkReceiverExist?.contactPic,
          messageId: messageId,
        };

        didMessageData = await DidMessageListModel.findOneAndUpdate(
          {
            messageId: messageId,
          }, // Filter to find the correct document
          updatedData,
          {
            new: true,
          }, // Return the updated document
        );
      } else {
        if (!(from_user_uuid && to_user_uuid)) {
          const dataToInsert = {
            direction: direction,
            message: text,
            chatId: chatId,
            messageMimeType: "sms",
            userUuid: userData.userUuid,
            senderId: from_user_uuid || fromNumber,
            toName: to_user_name,
            toProfilePic: to_user_profile,
            fromName: receiverName,
            fromProfilePic: checkReceiverExist?.contactPic,
            messageId: messageId,
          };
          const DidMessage = new DidMessageListModel(dataToInsert);
          didMessageData = await DidMessage.save();
        }

        if (requestData?.customData?.getUsersByExtensions) {
          for (const userData of requestData.customData?.getUsersByExtensions) {
            const socketData = {
              domain: userData?.domain,
              type: "sms",
              value: "",
              from: fromNumber,
              name: "",
              didNumber: toNumber,
              didName: "",
              time: didMessageData?.createdAt,
              duration: 0,
              vmfile: "",
              accountCode: userData?.uuid,
              tenant_uuid: userData?.companyUuid,
              extension: userData?.extension,
              chatId: chatId,
              message: text || "",
            };

            const notificationPayload = {
              type: "sms",
              email_notification: {
                service_type: "SMTP",
                data: {},
              },
              socket_notification: {
                service_type: "SOCKET",
                data: socketData,
              },
              // sms_notification: {
              //     service_type: "DIDWW",
              //     data: {}
              // },
              // device_notification: {
              //     service_type: 'FIREBASE',
              //     data: requestData?.customData?.getUser
              // }
              device_notification: {
                service_type: "FIREBASE",
                data: {},
              },
            };

            const finalNotificationPayload = {
              notification_payload: notificationPayload,
              notification_settings: requestData?.customData?.getUser?.settings?.notification_settings,
            };

            const notificationApiResponse = await NotificationApiService.callNotificationApi(
              "notification/send",
              "POST",
              finalNotificationPayload, // Data if it's a POST request
              requestData?.customData?.getUser,
            );

            const notificationResponse = notificationApiResponse?.data?.data?.result;
            responseData.push(notificationResponse);
          }
        }
        /***********************************/
      }

      responseData.push(didMessageData);
      return responseData;
    } catch (error) {
      throw new HttpException(422, `${error?.message} `);
    }
  }

  public static getInboundSmsByTelnyx = async (requestData: any, userData: IUser): Promise<object> => {
    try {
      const responseData: any[] = [];
      let fromNumber = requestData?.data?.payload?.from?.phone_number;
      let toNumber = requestData?.data?.payload?.to?.[0]?.phone_number;
      // let direction = requestData?.data?.payload?.direction;
      let direction = "Inbound";
      let text = requestData?.data?.payload?.text;
      let to_user_uuid = requestData?.data?.customData?.getUsersByExtensions?.[0]?.uuid;
      let from_user_uuid = requestData?.data?.customData?.from_user_uuid;
      let messageId = requestData?.data?.id;
      const extensions: any[] = [requestData?.data?.customData?.getUsersByExtensions[0]?.extension];

      // STOP / START / HELP handling and the confirmation, same as the DIDWW path.
      const keyword = await handleInboundKeyword(
        toNumber,
        fromNumber,
        text,
        requestData?.data?.customData?.getUser?.company_uuid || null,
      );
      if (keyword.reply) {
        await SmsRepository.sendKeywordReply("TELNYX", toNumber, fromNumber, keyword.reply);
      }

      const partialId1: string = SmsRepository.createPrivateChatId([toNumber, fromNumber]);
      let partialId2: string;
      if (to_user_uuid && from_user_uuid) {
        partialId2 = SmsRepository.createPrivateChatId([to_user_uuid, from_user_uuid]);
      } else {
        partialId2 = to_user_uuid || from_user_uuid || "";
      }
      const chatId = `${partialId1}_${partialId2} `;

      const dataToUpsert = {
        to: toNumber,
        from: fromNumber,
        text: text,
        chatId: chatId,
        users: [to_user_uuid, from_user_uuid],
        metaData: {
          lastMessage: text,
          direction: "Inbound",
          timestamp: new Date().toISOString(), // Use current timestamp
        },
      };
      const existingChat = await DidSmsListModel.findOne({
        chatId,
      });
      if (existingChat === null) {
        const newChat = new DidSmsListModel(dataToUpsert);
        await newChat.save();
      } else {
        const updatedChat = await DidSmsListModel.findOneAndUpdate(
          {
            chatId,
          },
          {
            $set: {
              "metaData.lastMessage": text,
              "metaData.timestamp": new Date().toISOString(),
            },
          },
          {
            new: true,
          },
        );
      }

      let didMessageData: any;

      const checkDidMessageListModel = await DidMessageListModel.findOne({
        messageId: messageId,
      });
      if (checkDidMessageListModel) {
        // update same message ID
        const updatedData = {
          direction: "Inbound",
          message: text,
          chatId: chatId,
          messageMimeType: "sms",
          senderId: from_user_uuid || fromNumber,
          messageId: messageId,
        };

        didMessageData = await DidMessageListModel.findOneAndUpdate(
          {
            messageId: messageId,
          }, // Filter to find the correct document
          updatedData,
          {
            new: true,
          }, // Return the updated document
        );
      } else {
        if (!(from_user_uuid && to_user_uuid)) {
          const dataToInsert = {
            direction: "Inbound",
            message: text,
            chatId: chatId,
            messageMimeType: "sms",
            userUuid: userData.userUuid,
            senderId: from_user_uuid || fromNumber,
            messageId: messageId,
          };
          const DidMessage = new DidMessageListModel(dataToInsert);
          didMessageData = await DidMessage.save();
        }

        if (requestData?.customData?.getUsersByExtensions) {
          for (const userData of requestData.customData?.getUsersByExtensions) {
            const socketData = {
              domain: userData?.domain,
              type: "sms",
              value: "",
              from: fromNumber,
              name: "",
              didNumber: toNumber,
              didName: "",
              time: didMessageData?.createdAt,
              duration: 0,
              vmfile: "",
              accountCode: userData?.uuid,
              tenant_uuid: userData?.companyUuid,
              extension: userData?.extension,
              chatId: chatId,
            };

            const notificationPayload = {
              type: "sms",
              email_notification: {
                service_type: "SENDGRID",
                data: {},
              },
              socket_notification: {
                service_type: "SOCKET",
                data: socketData,
              },
              sms_notification: {
                service_type: "TELNYX",
                data: {},
              },
              // device_notification: {
              //     service_type: 'FIREBASE',
              //     data: requestData?.customData?.getUser
              // }
              device_notification: {
                service_type: "FIREBASE",
                data: {},
              },
            };

            const finalNotificationPayload = {
              notification_payload: notificationPayload,
              notification_settings: requestData?.customData?.getUser?.settings?.notification_settings,
            };

            const notificationApiResponse = await NotificationApiService.callNotificationApi(
              "notification/send",
              "POST",
              finalNotificationPayload, // Data if it's a POST request
              requestData?.customData?.getUser,
            );

            const notificationResponse = notificationApiResponse?.data?.data?.result;
            responseData.push(notificationResponse);
          }
        }
      }

      responseData.push(didMessageData);
      return responseData;
    } catch (error) {
      console.error("Error processing SMS:", error);
      throw new HttpException(422, `${error?.message} `);
    }
  };

  public static async getOmniInboundSms(requestData: any, userData: IUser): Promise<object> {
    try {
      console.log("=== getOmniInboundSms(): RAW requestData ===");
      console.log(JSON.stringify(requestData, null, 2));

      const responseData: any[] = [];

      // Ignore Instagram echo messages
      if (requestData?.entry?.[0]?.messaging?.[0]?.message?.is_echo && requestData?.omniChannelType === "instagram") {
        console.log("Instagram echo message → Ignored");
        return;
      }

      console.log("OmniChannelType:", requestData?.omniChannelType);
      console.log("CustomData:", requestData?.customData);

      let toNumber: any;
      let fromNumber: any;
      let toName: any;
      let direction: string = "Inbound";
      let text: any;
      let messageId: any;
      let messageMimeType: any;
      let URL: string;
      let phone_number_id: string;
      const providerType = requestData?.customData?.type;

      // User details
      console.log("=== Extracting User Details ===");
      let to_user_uuid = requestData?.customData?.getUsersByExtensions?.[0]?.uuid;
      const companyId = requestData?.customData?.getUsersByExtensions?.[0]?.company_uuid;
      const siteId = requestData?.customData?.getUsersByExtensions?.[0]?.site_uuid;
      let from_user_uuid = requestData?.customData?.from_user_uuid;

      console.log({
        to_user_uuid,
        from_user_uuid,
        companyId,
        siteId,
      });

      // ======================== FACEBOOK ========================
      if (requestData?.omniChannelType === "facebook") {
        console.log("=== FACEBOOK Payload Detected ===");
        console.log(JSON.stringify(requestData, null, 2));

        fromNumber = requestData?.entry?.[0]?.id;
        toNumber = requestData?.entry?.[0]?.messaging?.[0]?.sender?.id;
        phone_number_id = fromNumber;

        console.log("Facebook fromNumber:", fromNumber);
        console.log("Facebook toNumber:", toNumber);

        URL = `${secret.GRAPH_API_URL}/${fromNumber}`;
        console.log("Facebook Username Lookup URL:", URL);

        toName = await SmsRepository.getUsernameById(
          toNumber,
          requestData?.customData?.getOmniChannelDetails?.token,
          "messenger",
          URL,
        );

        text = requestData?.entry?.[0]?.messaging?.[0]?.message?.text;
        messageId = requestData?.entry?.[0]?.messaging?.[0]?.message?.mid;
        messageMimeType = "sms";

        console.log({ toName, text, messageId });
      }

      // ======================== INSTAGRAM ========================
      if (requestData?.omniChannelType === "instagram") {
        console.log("=== INSTAGRAM Payload Detected ===");
        console.log(JSON.stringify(requestData, null, 2));

        fromNumber = requestData?.entry?.[0]?.id;
        toNumber = requestData?.entry?.[0]?.messaging?.[0]?.sender?.id;
        phone_number_id = fromNumber;

        console.log("Instagram fromNumber:", fromNumber);
        console.log("Instagram toNumber:", toNumber);

        URL = `${secret.INSTAGRAM_API_URL}/${fromNumber}`;

        toName = await SmsRepository.getUsernameById(
          toNumber,
          requestData?.customData?.getOmniChannelDetails?.token,
          requestData?.omniChannelType,
          URL,
        );

        text = requestData?.entry?.[0]?.messaging?.[0]?.message?.text;
        messageId = requestData?.entry?.[0]?.messaging?.[0]?.message?.mid;
        messageMimeType = "sms";

        console.log({ toName, text, messageId });
      }
      let omniChatId = requestData?.entry?.[0]?.id;
      // ======================== WHATSAPP ========================
      if (requestData?.omniChannelType === "whatsapp") {
        console.log("=== WHATSAPP Payload Detected ===");
        console.log(JSON.stringify(requestData, null, 2));

        toNumber = await CommonHelper.ensurePlusPrefix(
          requestData?.entry?.[0]?.changes?.[0]?.value?.messages?.[0]?.from,
        );
        fromNumber = await CommonHelper.ensurePlusPrefix(
          requestData?.entry?.[0]?.changes?.[0]?.value?.metadata?.display_phone_number,
        );

        console.log("WhatsApp Numbers:", { fromNumber, toNumber });

        toName = requestData?.entry?.[0]?.changes?.[0]?.value?.contacts?.[0]?.profile?.name;
        text = requestData?.entry?.[0]?.changes?.[0]?.value?.messages?.[0]?.text?.body;
        messageId = requestData?.entry?.[0]?.changes?.[0]?.value?.messages?.[0]?.id || 0;
        messageMimeType = requestData?.entry?.[0]?.changes?.[0]?.value?.messages?.[0]?.type || "sms";

        phone_number_id = requestData?.entry?.[0]?.changes?.[0]?.value?.metadata?.display_phone_number;

        console.log({ toName, text, messageId, messageMimeType });
      }

      // ======================== TELEGRAM ========================
      if (requestData?.omniChannelType === "telegram") {
        // console.log("=== TELEGRAM Payload Detected ===");
        // console.log("Telegram Raw Payload:", JSON.stringify(requestData, null, 2));
        fromNumber = requestData?.businessId;
        toNumber = requestData?.message?.from?.id?.toString?.();
        phone_number_id = requestData?.businessId;

        // console.log("TELEGRAM: fromNumber (businessId):", fromNumber);
        // console.log("TELEGRAM: toNumber (userId):", toNumber);

        toName = `${requestData?.message?.from?.first_name} ${requestData?.message?.from?.last_name ? requestData?.message?.from?.last_name : ""}`;
        //console.log("TELEGRAM: Sender Name:", toName);

        text = requestData?.message?.text;
        messageId = requestData?.message?.message_id;
        messageMimeType = "sms";

        // console.log("TELEGRAM Extracted Data:", {
        //     toName,
        //     text,
        //     messageId,
        //     messageMimeType
        // });
        omniChatId = requestData?.chat?.id;
      }

      // ======================== CHAT ID CREATION ========================
      //console.log("=== Creating Chat IDs ===");

      const extensions: any[] = [requestData?.customData?.getUsersByExtensions?.[0]?.extension];

      const partialId1: string = SmsRepository.createPrivateChatId([toNumber, fromNumber]);

      let partialId2: string;
      // if (to_user_uuid && from_user_uuid) {
      //     partialId2 = SmsRepository.createPrivateChatId([to_user_uuid, from_user_uuid]);
      // } else {
      //     partialId2 = to_user_uuid || from_user_uuid || "";
      // }
      partialId2 = from_user_uuid;

      const chatId = `${partialId1}_${partialId2}`;

      //console.log("Chat ID:", chatId);
      //console.log("OmniChat ID:", omniChatId);

      const dataToUpsert = {
        to: toNumber,
        from: fromNumber,
        toName,
        chatId,
        omniChatId,
        companyId,
        siteId,
        providerType,
        users: [to_user_uuid, from_user_uuid],
        metaData: {
          lastMessage: text,
          direction: "Inbound",
          timestamp: new Date().toISOString(),
        },
      };

      //console.log("Upsert Chat Payload:", dataToUpsert);

      const existingChat = await OmniDidList.findOne({ chatId });
      //console.log("Existing Chat:", existingChat ? "FOUND" : "NEW CHAT");

      if (!existingChat) {
        await new OmniDidList(dataToUpsert).save();
        console.log("New Chat Saved.");
      } else {
        await OmniDidList.findOneAndUpdate(
          { chatId },
          {
            $set: {
              toName,
              "metaData.lastMessage": text,
              "metaData.timestamp": new Date().toISOString(),
            },
          },
          { new: true },
        );
        console.log("Chat Updated.");
      }

      // ---------------- CHAT MESSAGE INSERT / UPDATE ----------------
      //console.log("=== Saving Chat Message ===");
      //console.log("MessageId:", messageId);

      const existingMessage = await OmniChatList.findOne({ messageId });

      let didMessageData: any;

      if (existingMessage) {
        //console.log("Message Already Exists → Updating");
        didMessageData = await OmniChatList.findOneAndUpdate(
          { messageId },
          {
            direction,
            message: text,
            chatId,
            omniChatId,
            messageMimeType,
            senderId: from_user_uuid || fromNumber,
            messageId,
            response: requestData,
          },
          { new: true },
        );
      } else {
        //console.log("New Message → Inserting");
        didMessageData = await new OmniChatList({
          direction,
          message: text,
          chatId,
          omniChatId,
          messageMimeType,
          senderId: from_user_uuid || fromNumber,
          messageId,
          response: requestData,
        }).save();
      }

      // console.log("Message Saved:", didMessageData);

      // -------------> AI Auto Reply --------------- //
      console.log("=== Checking AI Settings ===");
      let AISettingType = requestData?.omniChannelType?.toUpperCase();
      const checkAISetting = await AISetting.findOne({
        where: {
          name: AISettingType,
          type: "AI_BOT",
          company_uuid: userData?.companyUuid,
          agentId: { [Op.not]: null },
        },
        attributes: ["agentId"],
      });

      console.log("AI Setting:", checkAISetting);

      if (checkAISetting) {
        console.log("AI Auto Reply ENABLED");

        const checkAiSessionIdExist = await OmniDidList.findOne({
          chatId,
          aiSessionId: { $ne: null },
        }).select("aiSessionId");

        const AIToken = await CommonHelper.getToken(userData?.companyUuid);

        const ai_url = `${secret.AI_API_URL}/api/question`;
        const ai_payload = {
          text: text,
          token: AIToken?.tokenId,
          agentId: checkAISetting?.agentId,
          sessionId: checkAiSessionIdExist?.aiSessionId || null,
        };

        console.log("AI Request Payload:", ai_payload);

        try {
          const aiResponse = await axios.post(ai_url, ai_payload, {
            headers: { "Content-Type": "application/json" },
          });
          console.log("AI Response:", aiResponse?.data);

          const omniAiPayload = {
            from: fromNumber,
            to: toNumber,
            type: requestData?.omniChannelType,
            text: aiResponse?.data?.answer,
            components: [],
            template_name: null,
            phone_number_id,
          };

          console.log("AI → Omni Response Payload:", omniAiPayload);

          let decodedData = await CommonHelper.sendAiGeneratedResponse(omniAiPayload);
          decodedData.aiSessionId = checkAiSessionIdExist?.aiSessionId;

          await this.sendSmsByOmni(decodedData, userData, true);
          console.log("AI Auto Reply Sent");
        } catch (err: any) {
          console.error("AI Error:", err.message);
        }
      }

      // -------------> Notifications --------------- //
      console.log("=== Sending Notifications ===");

      if (requestData.customData?.getOmniChannelDetails) {
        for (const member of requestData.customData?.getOmniChannelDetails?.channel_members) {
          console.log("Sending Notification To Member:", member?.email);

          const socketData = {
            domain: member?.domain,
            type: "omni_channel",
            channel_category: requestData?.omniChannelType,
            value: "",
            from: fromNumber,
            name: "",
            didNumber: toNumber,
            didName: "",
            time: didMessageData?.createdAt,
            duration: 0,
            vmfile: "",
            accountCode: member?.userUuid,
            tenant_uuid: member?.companyUuid,
            extension: member?.extension,
            chatId,
          };

          const notificationPayload = {
            type: "sms",
            email_notification: {
              service_type: "SENDGRID",
              data: {},
            },
            socket_notification: {
              service_type: "SOCKET",
              data: socketData,
            },
            sms_notification: {
              service_type: "DIDWW",
              data: {},
            },
            device_notification: {
              service_type: "FIREBASE",
              data: {},
            },
          };

          const finalNotificationPayload = {
            notification_payload: notificationPayload,
            notification_settings: requestData?.customData?.getUser?.settings?.notification_settings,
          };

          await NotificationApiService.callNotificationApi(
            "notification/send",
            "POST",
            finalNotificationPayload,
            member?.email,
          );

          console.log("Notification Sent To:", member?.email);
        }
      }

      responseData.push(didMessageData);
      return responseData;
    } catch (error: any) {
      console.error("ERROR in getOmniInboundSms():", error);
      throw new HttpException(422, `${error?.message}`);
    }
  }

  public static async getUsernameById(key: string, pageSecret: string, platform: string, URL): Promise<any> {
    try {
      const response = await axios.get(
        `${URL}/conversations?platform=${platform}&fields=participants&access_token=${pageSecret}`,
      );

      for (const conversation of response.data.data) {
        for (const participant of conversation.participants.data) {
          if (participant.id === key) {
            return platform === "instagram" ? participant?.username : participant?.name;
          }
        }
      }
      return null;
    } catch (error) {
      console.log(`Send SMS getUsernameById notification error: ${error?.message}`);
    }
  }

  public static createPrivateChatId(obj: any[]): string {
    const sortAlphaNum = (a: string, b: string) => a.localeCompare(b, "en", { numeric: true });

    // Fix: convert everything to strings
    const arr = obj.map(String);

    return arr.sort(sortAlphaNum).join("_");
  }

  static checkDayIndex = async (day: string): Promise<number> => {
    const days = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
    return days.indexOf(day);
  };

  public static async reportSummarySMS(requestData: any): Promise<object> {
    try {
      const page = requestData.page || 1;
      const limit = requestData.limit || 10;
      const sort = requestData?.sort
        ? requestData?.sort
        : {
            key: "createdAt",
            desc: false,
          };
      const sortBy = sort?.key ? (sort?.key == "created_at" ? "createdAt" : sort?.key) : "createdAt";
      const sortOrder = sort?.desc === undefined ? "DESC" : sort?.desc ? "DESC" : "ASC";
      const sortObj: any = {
        [sortBy]: sortOrder === "ASC" ? 1 : -1,
      };
      const search = requestData?.search || "";

      //filtering
      const { filter = [] } = requestData;
      const dateFilter = filter.find((f: any) => f.key === "date");
      let matchStage: any = { messageCost: { $exists: true, $ne: null } };

      if (dateFilter?.value?.from && dateFilter?.value?.to) {
        const fromDate = new Date(dateFilter.value.from);
        const toDate = new Date(dateFilter.value.to);
        if (isValidDate(fromDate) && isValidDate(toDate)) {
          toDate.setHours(23, 59, 59, 999); // include end of day
          matchStage.createdAt = { $gte: fromDate, $lte: toDate };
        }
      }

      // -------------------
      // Phone filter
      // -------------------
      const phoneFilter = filter.find((f: any) => f.key === "phone");
      const countryFilter = filter.find((f: any) => f.key === "country");

      //end filtering

      //global search
      if (search) {
        const safeSearch = CommonHelper.escapeRegex(search);
        matchStage.$or = [
          ...(matchStage.$or || []),
          { from: { $regex: safeSearch, $options: "i" } },
          { to: { $regex: safeSearch, $options: "i" } },
          { chatId: { $regex: safeSearch, $options: "i" } },
          { message_cost: { $regex: safeSearch, $options: "i" } },
          { destinationCountry: { $regex: safeSearch, $options: "i" } },
        ];
      }

      const chats = await DidMessageListModel.aggregate([
        { $match: matchStage },

        {
          $lookup: {
            from: "did_sms_lists",
            localField: "chatId",
            foreignField: "chatId",
            as: "sms_list",
          },
        },

        {
          $unwind: "$sms_list",
        },

        // -------------------
        // Phone filter
        ...(phoneFilter?.value
          ? [
              {
                $match: {
                  $or: [
                    {
                      "sms_list.from": {
                        $regex: CommonHelper.escapeRegex(phoneFilter.value),
                        $options: "i",
                      },
                    },
                    {
                      "sms_list.to": {
                        $regex: CommonHelper.escapeRegex(phoneFilter.value),
                        $options: "i",
                      },
                    },
                    {
                      "sms_list.from": {
                        $regex: CommonHelper.escapeRegex(String(phoneFilter.value).replace(/\+/g, "")),
                        $options: "i",
                      },
                    },
                    {
                      "sms_list.to": {
                        $regex: CommonHelper.escapeRegex(String(phoneFilter.value).replace(/\+/g, "")),
                        $options: "i",
                      },
                    },
                  ],
                },
              },
            ]
          : []),

        // -------------------
        // COUNTRY filter
        ...(countryFilter?.value
          ? [
              {
                $match: {
                  destinationCountry: {
                    $regex: countryFilter.value,
                    $options: "i",
                  },
                },
              },
            ]
          : []),

        {
          $addFields: {
            usersFull: "$sms_list.users", // keep the original array
          },
        },

        {
          $unwind: "$sms_list.users",
        },

        {
          $match: {
            "sms_list.users": { $ne: "" }, // ignore empty users
            messageCost: { $exists: true, $nin: [null, 0] },
          },
        },
        {
          $group: {
            _id: "$sms_list.users", // group by user UUID,
            chat_id: { $first: "$chatId" },
            count: { $sum: 1 },
            total_sms: { $sum: 1 },
            message_cost: { $sum: { $toDouble: "$messageCost" } }, //Convert string to number before summing
            from: { $first: "$sms_list.from" },
            to: { $first: "$sms_list.to" },
            sender_id: { $first: "$senderId" },
            user_uuid: { $first: "$userUuid" },
            user: { $first: "$usersFull" },
            destination_country: { $first: "$destinationCountry" },
            user_details: { $first: "$userDetails" },
          },
        },
        { $sort: sortObj },
        { $skip: (page - 1) * limit },
        { $limit: limit },
      ]);
      //for pagination total count
      const addUsersFullStage = {
        $addFields: { usersFull: "$sms_list.users" },
      };
      const unwindStages = [{ $unwind: "$sms_list.users" }, { $match: { "sms_list.users": { $ne: "" } } }];
      const totalUsersAgg = await DidMessageListModel.aggregate([
        { $match: matchStage },
        {
          $lookup: {
            from: "did_sms_lists",
            localField: "chatId",
            foreignField: "chatId",
            as: "sms_list",
          },
        },
        { $unwind: "$sms_list" },
        ...(phoneFilter?.value
          ? [
              {
                $match: {
                  $or: [
                    {
                      "sms_list.from": {
                        $regex: CommonHelper.escapeRegex(phoneFilter.value),
                        $options: "i",
                      },
                    },
                    {
                      "sms_list.to": {
                        $regex: CommonHelper.escapeRegex(phoneFilter.value),
                        $options: "i",
                      },
                    },
                    {
                      "sms_list.from": {
                        $regex: CommonHelper.escapeRegex(String(phoneFilter.value).replace(/\+/g, "")),
                        $options: "i",
                      },
                    },
                    {
                      "sms_list.to": {
                        $regex: CommonHelper.escapeRegex(String(phoneFilter.value).replace(/\+/g, "")),
                        $options: "i",
                      },
                    },
                  ],
                },
              },
            ]
          : []),
        ...(countryFilter?.value
          ? [
              {
                $match: {
                  destinationCountry: {
                    $regex: countryFilter.value,
                    $options: "i",
                  },
                },
              },
            ]
          : []),
        addUsersFullStage,
        ...unwindStages,
        { $group: { _id: "$sms_list.users" } }, // only for count
      ]);

      const totalItems = totalUsersAgg.length;
      const totalPages = Math.ceil(totalItems / limit);
      const response = {
        limit,
        currentPage: page,
        totalItems,
        totalPages,
        rows: chats,
      };
      return response;
    } catch (error) {
      throw new HttpException(422, `${error?.message}`);
    }
  }

  static async updateSmsStatus(data: {
    provider_message_id: number;
    provider_status: string;
    status: string;
    delivered_at?: Date | null;
    raw_response: any;
  }) {
    // return SmsModel.update(
    //     {
    //         status: data.status,
    //         provider_status: data.provider_status,
    //         delivered_at: data.delivered_at,
    //         provider_response: JSON.stringify(data.raw_response),
    //     },
    //     {
    //         where: {
    //             provider_message_id: data.provider_message_id,
    //         },
    //     }
    // );
  }

  public static async smsWebhookOLD(requestData: any, userData: IUser): Promise<object> {
    try {
      console.log("=== smsWebhook(): RAW requestData ===");
      console.log(JSON.stringify(requestData, null, 2));

      const DLR_STATUS_MAP: Record<string, string> = {
        Delivered: "DELIVERED",
        Failed: "FAILED",
        Rejected: "REJECTED",
        Expired: "EXPIRED",
        Pending: "PENDING",
      };

      // 🔔 DLR webhook (outbound SMS status update)
      if (requestData?.messageId && requestData?.dlrStatus) {
        const didMessage = await DidMessageListModel.findOne({
          messageId: requestData.messageId,
        }).lean();

        if (!didMessage) return;

        const didSMS = await DidSmsListModel.findOne({
          chatId: didMessage.chatId,
        }).lean();

        const internalStatus = DLR_STATUS_MAP[requestData.dlrStatus] ?? "UNKNOWN";

        // await SmsRepository.updateSmsStatus({
        //     provider_message_id: requestData.messageId,
        //     provider_status: requestData.dlrStatus,
        //     status: internalStatus,
        //     delivered_at:
        //         requestData.dlrStatus === "Delivered"
        //             ? new Date(requestData.sentDateUTC)
        //             : null,
        //     raw_response: requestData,
        // });

        await DidMessageListModel.findOneAndUpdate(
          { messageId: requestData.messageId },
          {
            $set: {
              // messageCost: requestData.clientCost,
              dlrStatus: requestData.dlrStatus,
              status: requestData.status,
              delivered_at: requestData.dlrStatus === "Delivered" ? new Date(requestData.sentDateUTC) : null,
              raw_response: requestData,
            },
          },
          { new: true },
        );

        if (requestData?.dlrStatus === "Delivered") {
          const destinationAddress = requestData?.destinationAddress;
          const allowCountries = [{ country_prefix: "1" }, { country_prefix: "91" }];
          const isAllowedCountry = allowCountries.some((country) =>
            destinationAddress.startsWith(country.country_prefix),
          );

          const company = await Company.findOne({
            attributes: ["uuid", "sms", "sms_used", "amount"],
            where: { uuid: didMessage.companyId },
            paranoid: false,
          });
          if (!company) return;

          // CASE 1: Allowed country & SMS available
          if (isAllowedCountry && company.sms > 0 && company.sms_used < company.sms) {
            await Company.update(
              {
                sms_used: company.sms_used + 1,
              },
              { where: { uuid: didMessage.companyId }, paranoid: false },
            );
          }

          // CASE 2: Not allowed OR no SMS balance
          else {
            const smsCost = didMessage.messageCost ? parseFloat(didMessage.messageCost) : 0;

            await Company.update(
              {
                amount: company.amount - smsCost,
              },
              { where: { uuid: didMessage.companyId }, paranoid: false },
            );
          }
        }

        return {
          success: true,
          message: "SMS delivery status updated",
        };
      }

      return { success: true };
    } catch (error: any) {
      console.error("Error processing smsWebhook:", error);
      throw new HttpException(422, error.message);
    }
  }

  public static async smsWebhook(requestData: any, userData: IUser): Promise<object> {
    try {
      console.log("=== smsWebhook(): RAW requestData ===");
      console.log(JSON.stringify(requestData, null, 2));

      const DLR_STATUS_MAP: Record<string, string> = {
        Delivered: "DELIVERED",
        Failed: "FAILED",
        Rejected: "REJECTED",
        Expired: "EXPIRED",
        Pending: "PENDING",
      };

      // 🔔 DLR webhook (outbound SMS status update)
      if (requestData?.messageId && requestData?.dlrStatus) {
        const internalStatus = DLR_STATUS_MAP[requestData.dlrStatus] ?? "UNKNOWN";

        const didMessage = await DidMessageListModel.findOneAndUpdate(
          { messageId: requestData.messageId },
          {
            $set: {
              // messageCost: requestData.clientCost,
              dlrStatus: requestData.dlrStatus,
              status: requestData.status,
              delivered_at: requestData.dlrStatus === "Delivered" ? new Date(requestData.sentDateUTC) : null,
              raw_response: requestData,
            },
          },
          { new: true },
        );

        if (["Failed", "Rejected", "Expired"].includes(String(requestData?.dlrStatus || "").trim())) {
          await this.emitSmsFailureAlert({
            userUuid: didMessage?.userUuid || null,
            companyUuid: didMessage?.companyId || null,
            payload: {
              provider: "DLR_WEBHOOK",
              provider_message_id: requestData?.messageId,
              provider_status: requestData?.dlrStatus,
              internal_status: internalStatus,
              raw_response: requestData,
            },
          });
        }

        console.log("Updated Message:", didMessage);
        return {
          success: true,
          message: "SMS delivery status updated",
          data: didMessage,
        };
      }

      return { success: true };
    } catch (error: any) {
      console.error("Error processing smsWebhook:", error);
      throw new HttpException(422, error.message);
    }
  }

  public static async checkGoodAndBadWord(requestData: any): Promise<any> {
    try {
      return await CommonHelper.checkGoodAndBadWord(requestData);
    } catch (error: any) {
      console.error("Error processing smsWebhook:", error);
      throw new HttpException(422, error.message);
    }
  }
}
