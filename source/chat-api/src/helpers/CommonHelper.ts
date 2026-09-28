import moment from "moment-timezone";
import secret from "@/config/secret";
import * as crypto from "crypto";
import { NatsController } from "@/controllers/NatsController";
import { ChatActivities } from "@/models/ChatActivityModel";
import { NotificationController } from "@/controllers/NotificationController";
import { sleep } from "@/utils/commonUtils";

export default class CommonHelper {
  public static readonly algorithm = "aes-256-cbc";

  public static async sanitizePhoneNumber(
    fetchPhoneNumber: string,
    fetchPrefix: any,
  ) {
    if (fetchPhoneNumber !== undefined && fetchPhoneNumber !== "") {
      const regexCode = /^(?:[0-9] ?){10,13}[0-9]$/;

      let phoneNumber: any = fetchPhoneNumber.replace(/[^0-9]/g, "").trim();
      phoneNumber = (phoneNumber * 1).toString();

      let response: any = {};
      if (phoneNumber.match(regexCode) !== null) {
        response = { phoneNumber: `+${phoneNumber}`, message: "Valid" };
      } else {
        response = { phoneNumber: `+${phoneNumber}`, message: "Invalid" };
      }
      return response;
    }
  }

  public static validateEmail(value: string) {
    const expression: RegExp =
      /^(?!.*\.\.)[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;

    const result: boolean = expression.test(value);

    return result;
  }

  static async generateUniqueTimeString() {
    const currentTime = moment().unix();
    const randomPart = Math.floor(Math.random() * 90) + 10;
    return `${randomPart.toString()}${currentTime.toString()}`;
  }

  static async ensurePlusPrefix(input: string) {
    if (!input.startsWith("+")) {
      input = "+" + input;
    }
    return input;
  }

  static async removePlusPrefix(input: string) {
    return input.startsWith("+") ? input.substring(1) : input;
  }

  public static async getKeyAndIV(secret: string) {
    const key = crypto.createHash("sha256").update(secret).digest(); // 32 bytes
    const iv = key.subarray(0, 16); // First 16 bytes of the key as IV
    return { key, iv };
  }

  public static async encrypt(text: any) {
    const { key, iv } = await this.getKeyAndIV(secret.CRYPTO_SECRET);
    const cipher = crypto.createCipheriv(this.algorithm, key, iv);
    let encrypted = cipher.update(String(text), "utf8", "base64");
    encrypted += cipher.final("base64");
    return encrypted;
  }

  public static async decrypt(encryptedText: any) {
    const { key, iv } = await this.getKeyAndIV(secret.CRYPTO_SECRET);
    const decipher = crypto.createDecipheriv(this.algorithm, key, iv);
    let decrypted = decipher.update(String(encryptedText), "base64", "utf8");
    decrypted += decipher.final("utf8");
    return decrypted;
  }

  public static async timeZoneConversion(
    dateValue: any,
    timezoneName: string = "America/New_York",
  ) {
    return moment.utc().tz(timezoneName); // Default UTC date time
    // return moment.utc(dateValue).tz(timezoneName);
  }

  public static async toUtcConversion(
    dateValue: any,
    timezoneName: string = "America/New_York",
  ) {
    return moment
      .tz(dateValue, "YYYY-MM-DD HH:mm:ss", timezoneName)
      .utc()
      .format();
  }

  public static async timeZoneView(
    dateValue: any,
    timezoneName: string = "America/New_York",
  ) {
    // moment(dateValue).tz(timezoneName).format("YYYY-MM-DD- hh:mm A") // Date formate like 2025-03-09- 03:29 AM
    return moment(dateValue).tz(timezoneName).format("DD MMM, YYYY hh:mm A"); // Date formate like 09 Mar, 2025 03:39 AM
  }

  public static async replacePlaceholdersMessage(
    message: string,
    contactInfo: any,
  ): Promise<string> {
//     console.log(contactInfo, "<--contactInfo");

    const result = message.replace(/#(.*?)#/g, (_, key) => {
      return contactInfo[key] ?? "";
    });
    return result;
  }

  public static async generateUniqueCode(length: number = 6): Promise<string> {
    return Date.now()
      .toString(36)
      .substring(2, 2 + length)
      .toUpperCase();
  }

  public static readonly chunkArray = async <T>(
    array: T[],
    size: number,
  ): Promise<T[][]> => {
    return array.reduce<T[][]>((acc, _, i) => {
      if (i % size === 0) acc.push(array.slice(i, i + size));
      return acc;
    }, []);
  };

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

  public static async capitalize(str: string): Promise<string> {
    return str.charAt(0).toUpperCase() + str.slice(1);
  }

  public static async getDateWithTime(
    time: string,
    tz: string,
  ): Promise<Date | string> {
    const [hours, minutes, seconds = "0"] = time.split(":");
    const currDate = new Date();
    currDate.setHours(Number(hours), Number(minutes), Number(seconds), 0);
    return this.toUtcConversion(currDate, tz);
  }

  public static async getSession(userID: string): Promise<any> {
    if (!userID) return;
    try {
      return [{ socketId: [userID] }];
    } catch (err) {
      console.error("getSession ~ err.message:", err);
      return;
    }
  }

  public static async notifyViaPush(
    userID: string,
    meetingId: string,
    pushType: "voip" | "normal",
    callType: string,
    data: Record<string, any>,
  ): Promise<any> {
    try {
      if (pushType === "voip") {
        callType = `connect_${callType}`;
      }

      const requestBody = {
        userID,
        type: pushType === "voip" ? callType : "new_chat",
        meetingId,
        data,
        pushType,
      };
//       console.log("CommonHelper ~ notifyViaPush ~ requestBody:", requestBody);

      if (pushType === "voip") {
        await sleep(1000);
        await NotificationController.pushNotificationFromEvent(requestBody);
      } else {
        const sessionInfo = await NatsController.RequestEvent(
          "user.session.info",
          {
            userUuid: userID,
          },
        );

        if (sessionInfo?.response?.status === 200) {
          const mobileOnline =
            sessionInfo?.response?.data?.result?.mobileOnline === true;

//           console.log(
//             "CommonHelper ~ notifyViaPush ~ mobileOnline decision:",
//             mobileOnline,
//           );

          if (!mobileOnline) {
//             console.log("CommonHelper ~ notifyViaPush ~ mobileOnline: IF");
            await NotificationController.pushNotificationFromEvent(requestBody);
          } else {
//             console.log("CommonHelper ~ notifyViaPush ~ mobileOnline: ELSE");
          }
        }
      }
    } catch (err) {
      console.error("notifyViaPush ~ err.message:", err);
    }
  }

  public static async notifyViaEvent(
    event: string,
    payload: any,
    userId: string,
  ): Promise<void> {
    try {
      const sessions = await this.getSession(userId);
      if (sessions) {
        sessions?.forEach((socket) => {
          if (socket?.socketId.length > 0) {
            NatsController.publishEvent("socket.emitSocketId", {
              socketId: socket?.socketId,
              emitter: event,
              payload,
            });
          }
        });
      }
    } catch (err) {
      console.error("getSession ~ err.message:", err);
    }
  }

  public static async notifyActivityCount(userID): Promise<void> {
    try {
      const unreadByType = await ChatActivities.aggregate([
        { $match: { toUUID: userID, unread: true } },
        { $group: { _id: "$type", count: { $sum: 1 } } },
      ]);

      const unreadSummary = {
        all: 0,
        mention: 0,
        request: 0,
        meeting: 0,
      };

      for (const item of unreadByType) {
        const key = item._id.toLowerCase();
        if (unreadSummary.hasOwnProperty(key)) {
          unreadSummary[key] = item.count;
          unreadSummary.all += item.count;
        }
      }

      this.notifyViaEvent("activity-count", unreadSummary, userID);
    } catch (err) {
      console.error("notifyActivityCount ~ err.message:", err);
    }
  }

  public static async generateChatId(obj): Promise<any> {
    const sortAlphaNum = (a: any, b: any) =>
      a.localeCompare(b, "en", { numeric: true });
    return obj.sort(sortAlphaNum).join("_");
  }

  public static async getMentionUserId(obj): Promise<any> {
    const userIds = [];

    obj.message.forEach((msg) => {
      (msg.children || []).forEach((child) => {
        if (child.type === "mention" && child.userId) {
          if (child.userId === "__everyone__") {
            obj.receiverId.map((v) => userIds.push(v));
          } else {
            userIds.push(child.userId);
          }
        }
      });
    });

    return [...new Set(userIds)];
  }

  public static async getMessageText(obj) {
    let messageParts = [];

    (obj.message || []).forEach((msg) => {
      (msg.children || []).forEach((child) => {
        if (child.type === "mention" && child.character) {
          messageParts.push(child.character.trim());
        } else if (child.text && child.text.trim() !== "") {
          messageParts.push(child.text.trim());
        }
      });
    });

    let messageText = messageParts.join(" ").trim();

    if (!messageText && obj.gif && typeof obj.gif === "object") {
      messageText = "shared GIF";
    }

    // If messageText is empty but attachments exist
    if (
      !messageText &&
      Array.isArray(obj.attachments) &&
      obj.attachments.length > 0
    ) {
      messageText = "Shared a new file";
    }

    return messageText;
  }

  public static async filterBadWords(chatPayload): Promise<any> {
    if (!Array.isArray(chatPayload?.message)) {
      return chatPayload;
    }

    const badWords = [
      "shit",
      "motherfucker",
      "fuck",
      "bitch",
      "asshole",
      "ass",
      "damn",
      "crap",
      "dick",
      "piss",
      "bastard",
      "slut",
      "whore",
      "cunt",
      "fag",
      "nigger",
      "retard",
      "cock",
      "douche",
      "bloody",
      "vagina",
      "porn",
      "tits",
      "boobs",
      "cum",
      "blowjob",
      "handjob",
      "sexual",
      "nude",
      "jerk",
      "sex",
    ];

    const regex = new RegExp(`\\b(${badWords.join("|")})`, "gi");

    const censorText = (text) =>
      text.replace(regex, (w) => w[0] + "*".repeat(w.length - 1));

    return {
      ...chatPayload,
      message: chatPayload.message.map((block) => {
        if (block.type === "paragraph") {
          return {
            ...block,
            children: (block.children || []).map((child) => {
              if (child.type === "mention") {
                return child;
              }

              if (typeof child.text === "string") {
                return {
                  ...child,
                  text: censorText(child.text),
                };
              }

              return child;
            }),
          };
        }
        return block;
      }),
    };
  }
}
