import secret from "@/config/secret";
import moment from "moment-timezone";

type Weekday = "SUN" | "MON" | "TUE" | "WED" | "THU" | "FRI" | "SAT";

export default class CommonHelper {
  private static readonly DEFAULT_TIMEZONE = "America/New_York";

  private static normalizeTimezone(timezoneName?: string | null): string {
    return timezoneName && moment.tz.zone(timezoneName)
      ? timezoneName
      : CommonHelper.DEFAULT_TIMEZONE;
  }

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

  static generateMeetingUIDWithHyphen(): string {
    const chars = "0123456789ABCDEFGHIJKLMNOPQRSTUVWX";
    const randomSegment = () =>
      Array.from(
        { length: 3 },
        () => chars[Math.floor(Math.random() * chars.length)]
      ).join("");

    return `${randomSegment()}-${randomSegment()}-${randomSegment()}`;
  }
  static generateMeetingUID(): string {
    const chars = "0123456789abcdefghijklmnopqrstuvwxyz"; // Alphanumeric (lowercase)
    const meetingCode = Array.from(
      { length: 9 },
      () => chars[Math.floor(Math.random() * chars.length)]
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
    timezoneName: string = CommonHelper.DEFAULT_TIMEZONE
  ) {
    const timezone = CommonHelper.normalizeTimezone(timezoneName);
    // moment(dateValue).tz(timezoneName).format("YYYY-MM-DD- hh:mm A") // Date formate like 2025-03-09- 03:29 AM
    return moment(dateValue).tz(timezone).format("DD MMM, YYYY hh:mm A"); // Date formate like 09 Mar, 2025 03:39 AM
  }

  public static async toUtcConversion(
    dateValue: any,
    timezoneName: string = CommonHelper.DEFAULT_TIMEZONE
  ) {
    const timezone = CommonHelper.normalizeTimezone(timezoneName);
    return moment
      .tz(dateValue, "YYYY-MM-DD HH:mm:ss", timezone)
      .utc()
      .toDate();
  }

  static convertToUTC(
    startTime: string,
    timezone: string = CommonHelper.DEFAULT_TIMEZONE,
    duration: number = 15
  ) {
    const timezoneName = CommonHelper.normalizeTimezone(timezone);
    // Convert local start time to UTC
    const startUtc = moment
      .tz(startTime, "YYYY-MM-DD HH:mm:ss", timezoneName)
      .utc();

    // Calculate the end time by adding the duration (in minutes)
    const endUtc = startUtc.clone().add(duration, "minutes");

    return {
      startUtc: startUtc.format("YYYY-MM-DD HH:mm:ss"),
      endUtc: endUtc.format("YYYY-MM-DD HH:mm:ss"),
    };
  }

  static convertToLocal(utcTime?: Date | null, timezone: string = CommonHelper.DEFAULT_TIMEZONE) {
    if (!utcTime) {
      return null;
    }

    const timezoneName = CommonHelper.normalizeTimezone(timezone);
    const localTime = moment.utc(utcTime).tz(timezoneName);
    return localTime.format("YYYY-MM-DD hh:mm:ss A");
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

  // static async calculateNextRunAt({startAt, frequency,interval = 1,
  // }: {
  //   startAt: Date;
  //   frequency: "DAILY" | "WEEKLY" | "MONTHLY";
  //   interval?: number;
  // }): Promise<Date> {

  //   if (interval < 1) {
  //     throw new Error(
  //       "Interval must be greater than or equal to 1.",
  //     );
  //   }

  //   const nextRunAt = new Date(startAt);

  //   if (Number.isNaN(nextRunAt.getTime())) {
  //     throw new Error("Invalid start date.");
  //   }

  //   switch (frequency) {
  //     case "DAILY":
  //       nextRunAt.setUTCDate(
  //         nextRunAt.getUTCDate() + interval,
  //       );
  //       break;

  //     case "WEEKLY":
  //       nextRunAt.setUTCDate(
  //         nextRunAt.getUTCDate() + interval * 7,
  //       );
  //       break;

  //     case "MONTHLY": {
  //       const originalDay = nextRunAt.getUTCDate();

  //       nextRunAt.setUTCDate(1);

  //       nextRunAt.setUTCMonth(
  //         nextRunAt.getUTCMonth() + interval,
  //       );

  //       const lastDayOfMonth = new Date(
  //         Date.UTC(
  //           nextRunAt.getUTCFullYear(),
  //           nextRunAt.getUTCMonth() + 1,
  //           0,
  //         ),
  //       ).getUTCDate();

  //       nextRunAt.setUTCDate(
  //         Math.min(originalDay, lastDayOfMonth),
  //       );

  //       break;
  //     }

  //     default:
  //       throw new Error(
  //         `Invalid recurrence frequency ${frequency}`,
  //       );
  //   }

  //   return nextRunAt;
  // }

  static async calculateNextRunAt({startAt, frequency, interval = 1,byweekday = []}: {
    startAt: Date;
    frequency: "DAILY" | "WEEKLY" | "MONTHLY" | "CUSTOM";
    interval?: number;
    byweekday?: Weekday[];
  }): Promise<Date> {
    if (interval < 1) {
      throw new Error("Interval must be greater than or equal to 1.");
    }

    const nextRunAt = new Date(startAt);

    if (Number.isNaN(nextRunAt.getTime())) {
      throw new Error("Invalid start date.");
    }

    switch (frequency) {
      case "DAILY":
        nextRunAt.setUTCDate(nextRunAt.getUTCDate() + interval);
        break;

      case "WEEKLY":
        nextRunAt.setUTCDate(nextRunAt.getUTCDate() + interval * 7);
        break;

      case "MONTHLY": {
        const originalDay = nextRunAt.getUTCDate();

        nextRunAt.setUTCDate(1);
        nextRunAt.setUTCMonth(nextRunAt.getUTCMonth() + interval);

        const lastDayOfMonth = new Date(
          Date.UTC(
            nextRunAt.getUTCFullYear(),
            nextRunAt.getUTCMonth() + 1,
            0
          )
        ).getUTCDate();

        nextRunAt.setUTCDate(Math.min(originalDay, lastDayOfMonth));
        break;
      }

      case "CUSTOM": {
        if (!byweekday.length) {
          throw new Error(
            "At least one weekday is required for custom frequency."
          );
        }

        const weekdayMap: Record<Weekday, number> = {
          SUN: 0,
          MON: 1,
          TUE: 2,
          WED: 3,
          THU: 4,
          FRI: 5,
          SAT: 6,
        };

        const selectedDays = new Set(
          byweekday.map((day) => weekdayMap[day])
        );

        do {
          nextRunAt.setUTCDate(nextRunAt.getUTCDate() + 1);
        } while (!selectedDays.has(nextRunAt.getUTCDay()));

        break;
      }

      default:
        throw new Error(`Invalid recurrence frequency: ${frequency}`);
    }

    return nextRunAt;
  }



}

