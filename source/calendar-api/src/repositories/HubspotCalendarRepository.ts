import { HttpException } from "@/exceptions/HttpException";
import msal from "@azure/msal-node";
import { Client } from "@microsoft/microsoft-graph-client";
import axios from "axios";

const msalScope = ["offline_access", "Calendars.ReadWrite", "User.Read"];

type AzureCredentials = {
  clientId?: string;
  authority?: string;
  clientSecret?: string;
};

export class HubspotCalendarRepository {
  private static getAzureCredentials(
    requestData?: any
  ): Required<AzureCredentials> {
    const requestAzureDetails: AzureCredentials = requestData?.azure_details || {};
    return {
      clientId: requestAzureDetails?.clientId || process.env.CLIENT_ID || "",
      authority: requestAzureDetails?.authority || process.env.AUTHORITY || "",
      clientSecret:
        requestAzureDetails?.clientSecret || process.env.CLIENT_SECRET || "",
    };
  }

  private static getMsalClient(
    requestData?: any
  ): msal.ConfidentialClientApplication {
    const azureCredentials = this.getAzureCredentials(requestData);

    return new msal.ConfidentialClientApplication({
      auth: {
        clientId: azureCredentials.clientId,
        authority: azureCredentials.authority,
        clientSecret: azureCredentials.clientSecret,
      },
      system: {
        loggerOptions: {
          loggerCallback(loglevel, message, containsPii) {
            console.log(loglevel, message, containsPii);
          },
          piiLoggingEnabled: false,
          logLevel: 3,
        },
      },
    });
  }

  public static async calendarEventCreateHubspot(requestData: any): Promise<any> {
    try {
      let hubspotEventId = "";

      if (requestData?.hubspotAccessToken) {
        const result = await this.hubspotCalenderEventCreate(
          requestData,
          requestData?.hubspotAccessToken
        );
        hubspotEventId = result.id;
      }
      return {
        hubspotEventId,
      };
    } catch (error: any) {
      if (axios.isAxiosError(error)) {
        const status = error.response?.status || 500;
        const errorData = error.response?.data || error.message;
        console.error("HubSpot token error:", errorData);

        throw new HttpException(
          status,
          `HubSpot token error: ${JSON.stringify(errorData)}`
        );
      } else {
        console.error("Unexpected error:", error.message || error);
        throw new HttpException(422, `${error?.message}`);
      }
    }
  }

  public static async calendarEventGetHubspot(requestData: any): Promise<any> {
    try {
      const { meeting_id, hubspotAccessToken } = requestData;
      if (!meeting_id) {
        throw new HttpException(422, "Please provide meeting id");
      }
      if (!hubspotAccessToken) {
        throw new HttpException(422, "Please provide access token");
      }

      const accessToken = requestData?.hubspotAccessToken;

      const response = await axios.get(
        `https://api.hubapi.com/crm/v3/objects/meetings/${meeting_id}?properties=*`,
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
        console.error("HubSpot token error:", errorData);

        throw new HttpException(
          status,
          `HubSpot token error: ${JSON.stringify(errorData)}`
        );
      } else {
        console.error("Unexpected error:", error.message || error);
        throw new HttpException(422, `${error?.message}`);
      }
    }
  }

  public static async calendarEventDeleteHubspot(requestData: any): Promise<any> {
    try {
      const { meeting_id, hubspotAccessToken } = requestData;
      if (!meeting_id) {
        throw new HttpException(422, "Please provide meeting id");
      }
      if (!hubspotAccessToken) {
        throw new HttpException(422, "Please provide access token");
      }

      const accessToken = requestData?.hubspotAccessToken;

      const response = await axios.delete(
        `https://api.hubapi.com/crm/v3/objects/meetings/${meeting_id}`,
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
        console.error("HubSpot token error:", errorData);

        throw new HttpException(
          status,
          `HubSpot token error: ${JSON.stringify(errorData)}`
        );
      } else {
        console.error("Unexpected error:", error.message || error);
        throw new HttpException(422, `${error?.message}`);
      }
    }
  }

  public static async calendarEventUpdateHubspot(requestData: any): Promise<any> {
    try {
      const { meeting_id, hubspotAccessToken, properties } = requestData;
      if (!meeting_id) {
        throw new HttpException(422, "Please provide meeting id");
      }
      if (!hubspotAccessToken) {
        throw new HttpException(422, "Please provide access token");
      }

      const accessToken = requestData?.hubspotAccessToken;

      const response = await axios.patch(
        `https://api.hubapi.com/crm/v3/objects/meetings/${meeting_id}`,
        {
          properties,
        },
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
        console.error("HubSpot token error:", errorData);

        throw new HttpException(
          status,
          `HubSpot token error: ${JSON.stringify(errorData)}`
        );
      } else {
        console.error("Unexpected error:", error.message || error);
        throw new HttpException(422, `${error?.message}`);
      }
    }
  }

  public static hubspotCalenderCreate = async (requestData: any): Promise<any> => {
    try {
      const msalClient = this.getMsalClient(requestData);
      const refresh_token = requestData.hubspotAccessToken;
      const result: any = await msalClient.acquireTokenByRefreshToken({
        refreshToken: refresh_token,
        scopes: [...msalScope],
      });

      const accessToken = result.accessToken;

      const client = Client.init({
        authProvider: (done) => {
          done(null, accessToken);
        },
      });

      const calendar = {
        name: "Ucaas",
      };

      const resp = await client.api("/me/calendars").post(calendar);

      return resp;
    } catch (error: any) {
      throw new HttpException(422, `${error?.message}`);
    }
  };

  public static getHubspotOwerId = async (accessToken: string): Promise<any> => {
    try {
      const response = await axios.get("https://api.hubapi.com/crm/v3/owners", {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
      });

      if (!response.data?.results?.length) {
        throw new HttpException(404, "No owners found in HubSpot account");
      }
      return response.data.results[0].id;
    } catch (error: any) {
      if (axios.isAxiosError(error)) {
        const status = error.response?.status || 500;
        const errorData = error.response?.data || error.message;
        console.error("HubSpot token error:", errorData);

        throw new HttpException(
          status,
          `HubSpot token error: ${JSON.stringify(errorData)}`
        );
      } else {
        console.error("Unexpected error:", error.message || error);
        throw new HttpException(422, `${error?.message}`);
      }
    }
  };

  public static hubspotCalenderEventCreate = async (
    requestData: any,
    accessToken: string
  ): Promise<any> => {
    try {
      const { properties } = requestData;
      const hubspot_owner_id = await this.getHubspotOwerId(accessToken);

      const updatedProperties = {
        ...properties,
        hubspot_owner_id,
      };

      const response = await axios.post(
        "https://api.hubapi.com/crm/v3/objects/meetings",
        {
          properties: updatedProperties,
        },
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
        console.error("HubSpot token error:", errorData);

        throw new HttpException(
          status,
          `HubSpot token error: ${JSON.stringify(errorData)}`
        );
      } else {
        console.error("Unexpected error:", error.message || error);
        throw new HttpException(422, `${error?.message}`);
      }
    }
  };
}
