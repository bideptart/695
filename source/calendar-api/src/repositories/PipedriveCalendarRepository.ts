import { HttpException } from "@/exceptions/HttpException";
import axios from "axios";

export class PipedriveCalendarRepository {
  public static async calendarEventCreatePipedrive(
    requestData: any
  ): Promise<any> {
    try {
      const { pipedriveAccessToken: accessToken, eventdata } = requestData;

      const response = await axios.post(
        "https://api.pipedrive.com/v1/activities",
        {
          ...eventdata,
        },
        {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
        }
      );

      return response.data.data;
    } catch (error: any) {
      if (axios.isAxiosError(error)) {
        const status = error.response?.status || 500;
        const errorData = error.response?.data || error.message;
        console.error("Pipedrive token error:", errorData);

        throw new HttpException(
          status,
          `Pipedrive token error: ${JSON.stringify(errorData)}`
        );
      } else {
        console.error("Unexpected error:", error.message || error);
        throw new HttpException(422, `${error?.message}`);
      }
    }
  }

  public static async calendarEventGetPipedrive(requestData: any): Promise<any> {
    try {
      const { event_uid, pipedriveAccessToken } = requestData;

      if (!event_uid) {
        throw new HttpException(422, "Please provide event uid");
      }
      if (!pipedriveAccessToken) {
        throw new HttpException(422, "Please provide access token");
      }

      const accessToken = requestData?.pipedriveAccessToken;

      const response = await axios.get(`https://api.pipedrive.com/v1/${event_uid}`, {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
      });
      return response.data;
    } catch (error: any) {
      if (axios.isAxiosError(error)) {
        const status = error.response?.status || 500;
        const errorData = error.response?.data || error.message;
        console.error("Pipedrive error:", errorData);

        throw new HttpException(
          status,
          `Pipedrive error: ${JSON.stringify(errorData)}`
        );
      } else {
        console.error("Unexpected error:", error.message || error);
        throw new HttpException(422, `${error?.message}`);
      }
    }
  }

  public static async calendarEventDeletePipedrive(
    requestData: any
  ): Promise<any> {
    try {
      const { event_uid, pipedriveAccessToken } = requestData;

      if (!event_uid) {
        throw new HttpException(422, "Please provide event uid");
      }
      if (!pipedriveAccessToken) {
        throw new HttpException(422, "Please provide access token");
      }

      const accessToken = requestData?.pipedriveAccessToken;

      const response = await axios.delete(
        `https://api.pipedrive.com/v1/activities/${event_uid}`,
        {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
        }
      );
      return response.data;
    } catch (error: any) {
      if (axios.isAxiosError(error)) {
        const status = error.response?.status || 500;
        const errorData = error.response?.data || error.message;
        console.error("Pipedrive error:", errorData);

        throw new HttpException(
          status,
          `Pipedrive error: ${JSON.stringify(errorData)}`
        );
      } else {
        console.error("Unexpected error:", error.message || error);
        throw new HttpException(422, `${error?.message}`);
      }
    }
  }

  public static async calendarEventUpdatePipedrive(
    requestData: any
  ): Promise<any> {
    try {
      const { calendar_uid, event_uid, eventdata, pipedriveAccessToken } = requestData;
      if (!calendar_uid) {
        throw new HttpException(422, "Please provide calendar uid");
      }
      if (!event_uid) {
        throw new HttpException(422, "Please provide event uid");
      }
      if (!pipedriveAccessToken) {
        throw new HttpException(422, "Please provide access token");
      }

      const accessToken = requestData?.pipedriveAccessToken;

      const response = await axios.put(
        `https://api.pipedrive.com/v1/activities/${event_uid}`,
        eventdata,
        {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
        }
      );

      return response.data;
    } catch (error: any) {
      if (axios.isAxiosError(error)) {
        const status = error.response?.status || 500;
        const errorData = error.response?.data || error.message;
        console.error("Pipedrive error:", errorData);

        throw new HttpException(
          status,
          `Pipedrive error: ${JSON.stringify(errorData)}`
        );
      } else {
        console.error("Unexpected error:", error.message || error);
        throw new HttpException(422, `${error?.message}`);
      }
    }
  }
}
