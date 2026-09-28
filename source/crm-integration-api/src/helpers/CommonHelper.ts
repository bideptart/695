import moment from "moment-timezone";
import secret from "@/config/secret";

export default class CommonHelper {
  public static async sanitizePhoneNumber(
    fetchPhoneNumber: string,
    fetchPrefix: any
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


  static localToUTC = (localDateTime: string): Date => {
    const localDate = new Date(localDateTime);
    const utcDate = new Date(localDate.toISOString());
    return utcDate; // Converts to ISO string in UTC format
  };

  public static async timeZoneView(
    dateValue: any,
    timezoneName: string = "America/New_York"
  ) {
    // moment(dateValue).tz(timezoneName).format("YYYY-MM-DD- hh:mm A") // Date formate like 2025-03-09- 03:29 AM
    return moment(dateValue).tz(timezoneName).format("DD MMM, YYYY hh:mm A"); // Date formate like 09 Mar, 2025 03:39 AM
  }

  public static async toUtcConversion(
    dateValue: any,
    timezoneName: string = "America/New_York"
  ) {
    return moment
      .tz(dateValue, "YYYY-MM-DD HH:mm:ss", timezoneName)
      .utc()
      .toDate();
  }

  static convertToUTC(
    startTime: string,
    timezone: string = "America/New_York",
    duration: number = 15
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

  static convertToLocal(utcTime: Date, timezone: string = "America/New_York") {
    const localTime = moment.utc(utcTime, "YYYY-MM-DD HH:mm:ss").tz(timezone);

    return localTime.format("YYYY-MM-DD HH:mm:ss")
  }

  static async generateLengthBasedTimeString(length = 4) {
    const characters = 'abcdefghijklmnopqrstuvwxyz0123456789';
    const charactersLength = characters.length;

    let result = '';
    for (let i = 0; i < length; i++) {
      result += characters.charAt(Math.floor(Math.random() * charactersLength));
    }
    const currentTime = moment().valueOf().toString().slice(-4);
    return `${result}${currentTime}`;
  }

  static isoToMysqlDatetime(iso: string): string {
    const date = new Date(iso);


    const pad = (n: number) => String(n).padStart(2, '0');

    return (
      date.getUTCFullYear() +
      '-' +
      pad(date.getUTCMonth() + 1) +
      '-' +
      pad(date.getUTCDate()) +
      ' ' +
      pad(date.getUTCHours()) +
      ':' +
      pad(date.getUTCMinutes()) +
      ':' +
      pad(date.getUTCSeconds())
    );
  }

}