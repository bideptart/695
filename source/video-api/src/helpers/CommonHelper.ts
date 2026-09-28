import moment from "moment-timezone";
import secret from "@/config/secret";
import { v5 as uuidv5 } from "uuid";

export default class CommonHelper {
  public static readonly defaultTimezone = "Asia/Kolkata";

  static getTimezoneName(timezone?: string | null) {
    return timezone && moment.tz.zone(timezone)
      ? timezone
      : this.defaultTimezone;
  }

  static getUtcDateRangeFromLocalDates(
    filterDate: any,
    timezone?: string | null,
  ) {
    if (!filterDate?.from || !filterDate?.to) {
      return null;
    }

    const timezoneName = this.getTimezoneName(timezone);
    const fromDate = moment.tz(filterDate.from, timezoneName).startOf("day");
    const toDate = moment.tz(filterDate.to, timezoneName).endOf("day");

    if (!fromDate.isValid() || !toDate.isValid()) {
      return null;
    }

    return {
      fromDate: fromDate.utc().toDate(),
      toDate: toDate.utc().toDate(),
    };
  }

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
        response = { phoneNumber: phoneNumber, message: "Valid" };
      } else {
        response = { phoneNumber: phoneNumber, message: "Invalid" };
      }
      return response;
    }
  }

  public static generateUUIDv5(value: string) {
    const namespace = "6ba7b810-9dad-11d1-80b4-00c04fd430c8";
    const uniqueString = `${value.trim()}`;
    return uuidv5(uniqueString.toLowerCase(), namespace);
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

  static generateMeetingUIDWithHyphen(): string {
    const chars = "0123456789ABCDEFGHIJKLMNOPQRSTUVWX";
    const randomSegment = () =>
      Array.from(
        { length: 3 },
        () => chars[Math.floor(Math.random() * chars.length)],
      ).join("");

    return `${randomSegment()}-${randomSegment()}-${randomSegment()}`;
  }
  static generateMeetingUID(): string {
    const chars = "0123456789abcdefghijklmnopqrstuvwxyz"; // Alphanumeric (lowercase)
    const meetingCode = Array.from(
      { length: 9 },
      () => chars[Math.floor(Math.random() * chars.length)],
    ).join("");

    return `${secret.MEETING_SLUG}${meetingCode}`;
  }

  static localToUTC = (localDateTime: string): Date => {
    const localDate = new Date(localDateTime);
    const utcDate = new Date(localDate.toISOString());
    return utcDate; // Converts to ISO string in UTC format
  };

  public static async timeZoneView(
    dateValue: any,
    timezoneName: string = "America/New_York",
  ) {
    // moment(dateValue).tz(timezoneName).format("YYYY-MM-DD- hh:mm A") // Date formate like 2025-03-09- 03:29 AM
    return moment(dateValue).tz(timezoneName).format("DD MMM, YYYY hh:mm A"); // Date formate like 09 Mar, 2025 03:39 AM
  }

  public static async toUtcConversion(
    dateValue: any,
    timezoneName: string = "America/New_York",
  ) {
    return moment
      .tz(dateValue, "YYYY-MM-DD HH:mm:ss", timezoneName)
      .utc()
      .toDate();
  }

  static convertToUTC(
    startTime: string,
    timezone: string = "America/New_York",
    duration: number = 15,
  ) {
    // Convert local start time to UTC
    const startUtc = moment
      .tz(startTime, "YYYY-MM-DD HH:mm:ss", timezone)
      .utc();

    // Calculate the end time by adding the duration (in minutes)
    const endUtc = startUtc.clone().add(duration, "minutes");

    return {
      startUtc: startUtc.format("YYYY-MM-DD HH:mm:ss"),
      endUtc: endUtc.format("YYYY-MM-DD HH:mm:ss"),
    };
  }

  static convertToLocal(
    utcTime: Date,
    timezone: string = CommonHelper.defaultTimezone,
  ) {
    const timezoneName = this.getTimezoneName(timezone);
    const localTime = moment
      .utc(utcTime, "YYYY-MM-DD HH:mm:ss")
      .tz(timezoneName);

    return localTime.format("YYYY-MM-DD HH:mm:ss");
  }

  static async generateLengthBasedTimeString(length = 4) {
    const characters = "abcdefghijklmnopqrstuvwxyz0123456789";
    const charactersLength = characters.length;

    let result = "";
    for (let i = 0; i < length; i++) {
      result += characters.charAt(Math.floor(Math.random() * charactersLength));
    }
    const currentTime = moment().valueOf().toString().slice(-4);
    return `${result}${currentTime}`;
  }
}
