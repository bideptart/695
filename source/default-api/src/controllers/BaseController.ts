import { Response } from "express";
import User from "../models/User";
import axios, { AxiosResponse } from "axios";
import { WW_HEADER } from "@/helpers/didHelper";
import { DID_WW_URL } from "@/config/wwConfig";
import nodemailer from 'nodemailer';
import Country from "@/models/Country";
import { literal, Op } from "sequelize";
import { sequelize } from "../config/database";
export default class BaseController {
  public static sendErrorStatic(
    res: Response,
    message: string,
    data: Object | Array<Object> | null = null,
    statusCode: number = 422
  ) {
    let _response: {
      success: boolean;
      message: string;
      data?: Object | Array<Object> | null;
    } = { success: false, message };

    if (data) {
      _response["data"] = data;
    }

    return res.status(statusCode).json(_response);
  }
  public sendError(
    res: Response,
    message: string,
    data: Object | Array<Object> | null = null,
    statusCode: number = 422
  ) {
    let _response: {
      success: boolean;
      message: string;
      data?: Object | Array<Object> | null;
    } = { success: false, message };

    if (data) {
      _response["data"] = data;
    }

    return res.status(statusCode).json(_response);
  }
  public static sendSuccessStatic(
    res: Response,
    message: string = "Success",
    data: Object | Array<Object> | null = null,
    statusCode: number = 200,
    success: boolean = true
  ) {
    let _response: { success: boolean; data?: Object | Array<Object> | null | any } = {
      success,
      data: { message },
    };

    if (data) {
      if (!_response.data.result) {
        _response.data["result"] = data;
      } else {
        _response["data"] = {
          ...data,
        };
      }
    }

    return res.status(statusCode).json(_response);
  }
  public static async sendUserEmail(data: any) {
    const { email, subject, html } = data;
    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    const transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT),
      secure: false,
      auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS,
      },
    });
    const mailOptions = {
      from: process.env.SMTP_USER,
      to: email,
      subject: subject,
      html: html,
    };
    try {
      let resp = await transporter.sendMail(mailOptions);
      return true;
    } catch (error) {

      return false;
    }
  }


  public async getCountryInfoLegacy(num: any): Promise<any> {
    let userPrefix = '';
    num = num.replace('+', '');
    if (userPrefix !== '') {
      if (num.startsWith('0') || num.length <= 10) {
        num = userPrefix + num;
      }
    }
    const numberVariants: string[] = [];
    for (let i = num.length; i > 0; i--) {
      numberVariants.push(num.substring(0, i));
    }
    const country = await Country.findOne({
      where: {
        countryprefix: numberVariants
      }
    });
    return country;
  }

  public async getCountryInfo(num: any): Promise<any> {
    let userPrefix = '';
    num = String(num ?? '').replace('+', '');
    if (userPrefix !== '') {
      if (num.startsWith('0') || num.length <= 10) {
        num = userPrefix + num;
      }
    }
    const country = await Country.findOne({
      where: {
        [Op.and]: literal(
          `${sequelize.escape(num)} LIKE CONCAT(\`countryprefix\`, '%')`
        ),
      },
      order: [[literal("CHAR_LENGTH(`countryprefix`)"), "DESC"]],
    });
    return country;
  }

  public sendLoginError(
    res: Response,
    message: string,
    data: Object | Array<Object> | null = null,
    statusCode: number = 402
  ) {
    let _response: {
      success: boolean;
      message: string;
      data?: Object | Array<Object> | null;
    } = { success: false, message };

    if (data) {
      _response["data"] = data;
    }

    return res.status(statusCode).json(_response);
  }


  public sendSuccess(res: Response, message: string = "Success", data: Object | Array<Object> | null = null, statusCode: number = 200, success: boolean = true) {

    let _response: { success: boolean; data?: Object | Array<Object> | null | any } = { success: true, data: { message } };
    if (data) {
      if (!_response.data.result) {
        _response.data['result'] = data
      } else {
        _response["data"] = {
          ...data
        };
      }
    }

    return res.status(statusCode).json(_response);
  }

  public static async getExtension(): Promise<number> {
    const userExtension = Math.floor(Math.random() * (9999 - 1111 + 1)) + 1111; // Random number between 1111 and 9999

    // Check if the user extension already exists in the database
    const existingUser = await User.findOne({
      where: {
        extension: userExtension,
      },
    });

    // If the extension exists, call the function recursively to get a new one
    if (!existingUser) {
      return userExtension;
    }

    // If the extension already exists, recursively call getExtension
    return this.getExtension();
  }

  public calculateExpirationDate(plan_duration: number): string {
    const expirationDate = new Date(); // Start from the current date

    if (plan_duration == 1) {

      expirationDate.setMonth(expirationDate.getMonth() + 1); // Add 1 month
    } else if (plan_duration == 12) {

      expirationDate.setFullYear(expirationDate.getFullYear() + 1); // Add 1 year
    }

    return expirationDate.toISOString().split("T")[0]; // Return the date in 'YYYY-MM-DD' format
  }
  public calculateExpirationDateNew(plan_duration: number, startDate: any): string {
    const expirationDate = startDate ? new Date(startDate) : new Date(); // Use provided date or current date

    if (plan_duration === 1) {
      expirationDate.setMonth(expirationDate.getMonth() + 1); // Add 1 month
    } else if (plan_duration === 12) {
      expirationDate.setFullYear(expirationDate.getFullYear() + 1); // Add 1 year
    }

    return expirationDate.toISOString().split("T")[0]; // Format as 'YYYY-MM-DD'
  }

  // Method to get the SKU ID from available DID groups
  public async getSkuID(): Promise<string | null> {
    try {
      const response: AxiosResponse<any> = await axios.get(
        `${DID_WW_URL}did_groups?include=stock_keeping_units&is_available=true`,
        {
          headers: WW_HEADER,
        }
      );

      // Assuming the SKU data is structured as an array of DID groups, you can extract the first available SKU ID
      const skuData = response.data.data;

      if (skuData && skuData.length > 0) {
        const skuID = skuData[0].relationships.stock_keeping_units.data[0].id; // Adjust based on actual data structure
        return skuID; // Return the first SKU ID
      } else {
        return null; // No SKUs available
      }
    } catch (error: any) {
      console.error("Error fetching available SKUs:", error);
      return null; // In case of error, return null
    }
  }

  public async getOrderStatus(order_id: string): Promise<string | null> {
    try {
      const response: AxiosResponse<any> = await axios.get(
        `${DID_WW_URL}orders/${order_id}`,
        {
          headers: WW_HEADER,
        }
      );

      // Assuming the SKU data is structured as an array of DID groups, you can extract the first available SKU ID
      if (response.data && response.data.attributes) {
        return response.data.attributes.status; // Return the first SKU ID
      } else {
        return null; // No SKUs available
      }
    } catch (error: any) {
      console.error("Error fetching available SKUs:", error);
      return null; // In case of error, return null
    }
  }
}
