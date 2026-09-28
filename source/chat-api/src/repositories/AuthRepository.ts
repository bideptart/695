import secret from "@/config/secret";
import { HttpException } from "@/exceptions/HttpException";
import DeviceSecurity from "@/models/DeviceSecurityModel";
import CommonHelper from "@/helpers/CommonHelper";
import { MainApiService } from "@/services/MainApiService";

export class AuthRepository {
  public static decodeJwtToken(token: string): {
    header: Record<string, any>;
    payload: Record<string, any>;
  } {
    try {
      const tokenParts = token.split(".");

      if (tokenParts.length < 2) {
        throw new HttpException(422, "Invalid JWT format");
      }

      const parseJwtPart = (value: string): Record<string, any> => {
        const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
        const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
        const decodedValue = Buffer.from(padded, "base64").toString("utf-8");
        return JSON.parse(decodedValue);
      };

      return {
        header: parseJwtPart(tokenParts[0]),
        payload: parseJwtPart(tokenParts[1]),
      };
    } catch (error) {
      if (error instanceof HttpException) {
        throw error;
      }
      throw new HttpException(422, "Unable to decode JWT token");
    }
  }

  public static async testRoute(): Promise<any> {
    try {
      const mainApiResponse = await MainApiService.callMainApi(
        "notification/push",
        "POST",
        secret.PRIVATE_CALL_SECRET,
        { uuid: "89cce0b4-d52f-435d-bafa-db07ce938efb" }, // Data if it's a POST request
      );
//       console.log(
//         "AuthRepository ~ testRoute ~ mainApiResponse:",
//         mainApiResponse,
//       );

      return true;
    } catch (error) {
//       console.log("AuthRepository ~ testRoute ~ error:", error);
    }
  }

  public static async logout(
    request: any,
    req: any,
  ): Promise<object | boolean> {
    try {
      if (request?.device_id) {
        const checkDevice = await DeviceSecurity.findOne({
          where: {
            device_id: request?.device_id,
            device_type: request?.device_type,
          },
        });
        if (!checkDevice) {
          throw new HttpException(422, `Invalid device ID`);
        }
        await DeviceSecurity.destroy({
          where: {
            device_id: request?.device_id,
            source: "CONNECT",
          },
        });
      } else {
        await DeviceSecurity.destroy({
          where: {
            ip_address: await CommonHelper.getClientIp(req),
          },
        });
      }

      return true;
    } catch (error) {
      throw new HttpException(422, `${error?.message}`);
    }
  }
}
