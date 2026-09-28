import moment from "moment";
import secret from "@/config/secret";
import { HttpException } from "@/exceptions/HttpException";
import { IDeleteSmsRequest, IOverviewStatsRequest, ISmsListRequest, ISmsNotificationRequest, ISmsOmniRequest, ISmsRequest } from "@/interfaces/ISmsRequest";
import axios, { AxiosError } from "axios";
import qs from "qs";
import { DidSmsListModel } from "@/models/DidSmsListModel";
import { DidMessageListModel } from "@/models/DidMessageListModel";
import { IUser } from "@/RequestWithUser";
import { IAddResellerBrandRequest, ICreateBrandRequest, ICreateCampaignBrandRequest, IDeleteBrandRequest, IDeleteCampaignBrandRequest, IDeleteResellerBrandRequest, IMnoCampaignBrandUsecaseRequest, ISetIdentityStatusRequest } from "@/interfaces/IBrandRequest";
import { BrandModel } from "@/models/BrandModel";
import { CampaignBrandModel } from "@/models/CampaignBrandModel";
import { ResellerModel } from "@/models/ResellerModel";
import Company from "@/models/sqlModels/Company";

import { Sequelize, Op } from "sequelize";
import CommonHelper from "@/helpers/CommonHelper";
import Billing from "@/models/sqlModels/Billing";

export class TendDlcBrandRepository {

  public static basicAuthHeader = 'Basic ' + Buffer.from(`${secret.CSP_API_KEY}:${secret.CSP_SECRET_KEY}`).toString('base64');


  public static async creatBrand(requestData: ICreateBrandRequest, userData: IUser): Promise<any> {


    try {

      const payload = {
        entityType: requestData.entityType,
        firstName: requestData?.firstName,
        lastName: requestData?.lastName,
        displayName: requestData.displayName,
        companyName: requestData.companyName,
        ein: requestData.ein,
        einIssuingCountry: requestData.einIssuingCountry,
        phone: requestData.phone,
        street: requestData.street,
        city: requestData.city,
        state: requestData.state,
        postalCode: requestData.postalCode,
        country: requestData.country,
        email: requestData.email,
        stockSymbol: requestData.stockSymbol,
        stockExchange: requestData.stockExchange,
        ipAddress: requestData.ipAddress,
        website: requestData.website,
        brandRelationship: requestData.brandRelationship,
        vertical: requestData.vertical,
        altBusinessId: requestData.altBusinessId,
        altBusinessIdType: requestData.altBusinessIdType,
        referenceId: requestData.referenceId,
        mobilePhone: requestData.mobilePhone,
        businessContactEmail: requestData.businessContactEmail
      };

      const response = await axios.post(
        `${secret.TEN_DLC_API_PATH}/brand/nonBlocking`,
        payload,
        {
          headers: {
            'Authorization': this.basicAuthHeader,
            'Content-Type': 'application/json'
          }
        }
      );
      await BrandModel.create({
        companyUuid: userData.companyUuid,
        creatorUuid: userData.userUuid,
        firstName: requestData?.firstName,
        lastName: requestData?.lastName,
        entityType: payload?.entityType,
        companyName: payload?.companyName,
        displayName: payload.displayName,
        brandId: response?.data?.brandId,
        cspId: response?.data?.cspId,
        website: payload?.website,
        ein: payload?.ein,
        einIssuingCountry: payload?.einIssuingCountry,
        phone: payload?.phone,
        street: payload?.street,
        city: payload?.city,
        state: payload?.state,
        postalCode: payload?.postalCode,
        country: payload?.country,
        email: payload?.email,
        brandRelationship: payload?.brandRelationship,
        vertical: payload?.vertical,
        universalEin: response?.data?.universalEin,
        mobilePhone: payload?.mobilePhone,
        businessContactEmail: payload?.businessContactEmail,
        stockExchange: payload?.stockExchange,
        status: response?.data?.status,
        stockSymbol: payload?.stockSymbol,
      });

      return { message: "Brand created successfully" }

    } catch (error) {

      console.error('TCR Brand API Error:', error?.response?.data || error);
      throw new HttpException(422, `${error?.response?.data[0]?.description || error[0]?.description}`);

    }
  }

  public static async deleteBrand(requestData: IDeleteBrandRequest, userData: IUser): Promise<any> {

    try {

      const response = await axios.delete(`${secret.TEN_DLC_API_PATH}/brand/${requestData?.brandId}`,
        {
          headers: {
            'Authorization': this.basicAuthHeader,
            'Content-Type': 'application/json'
          }
        }
      );
      await BrandModel.deleteOne({ companyUuid: userData.companyUuid, brandId: requestData?.brandId });
      return { message: "Brand deleted successfully." }

    } catch (error) {
      console.error('TCR Brand API Error:', error?.response?.data || error);
      throw new HttpException(422, `${error?.response?.data[0]?.description || error[0]?.description}`);
    }
  }


  public static async creatBrandCampaign(requestData: ICreateCampaignBrandRequest, userData: IUser): Promise<any> {

    try {

      const payload = {
        companyUuid: userData.companyUuid,
        creatorUuid: userData.userUuid,
        brandId: requestData.brandId,
        usecase: requestData.usecase,
        subUsecases: requestData.subUsecases || [],
        resellerId: requestData.resellerId,
        description: requestData.description,
        sample1: requestData?.sample1,
        messageFlow: requestData?.messageFlow,
        mnoIds: requestData?.mnoIds,
        embeddedLink: false,
        embeddedPhone: false,
        termsAndConditions: true,
        numberPool: false,
        ageGated: false,
        directLending: false,
        subscriberOptin: true,
        // Now truthful: the inbound webhook honours STOP/START/HELP and the send
        // path blocks opted-out numbers (see helpers/optout.ts). Declaring these
        // true was previously false advertising to the registry.
        subscriberOptout: true,
        subscriberHelp: true,
        helpMessage: "Reply STOP to unsubscribe. Msg & data rates may apply.",
        referenceId: null,
        autoRenewal: true,
        tag: [],
        optinKeywords: "START,YES,UNSTOP",
        optoutKeywords: "STOP,STOPALL,UNSUBSCRIBE,CANCEL,END,QUIT",
        helpKeywords: "HELP,INFO",
        optinMessage: "You are opted back in. Reply STOP to unsubscribe.",
        optoutMessage: "You are unsubscribed and will receive no further messages. Reply START to opt back in.",
        privacyPolicyLink: null,
        termsAndConditionsLink: null,
        embeddedLinkSample: null
      };

      const getCompanyBalance = await Company.findOne({
        attributes: ['amount'],
        where: { uuid: userData.companyUuid }, paranoid: false, raw: true
      });

      if (!getCompanyBalance) {
        throw new HttpException(422, `Company not found.`);
      }

      const [updated] = await Company.update(
        { amount: Sequelize.literal(`amount - ${Number(requestData?.amount)}`) },
        {
          where: {
            uuid: userData.companyUuid,
            amount: { [Op.gte]: Number(requestData?.amount) }
          },
          paranoid: false
        }
      );

      if (updated === 0) {
        throw new HttpException(422, `Insufficient balance for creating this campaign.`);
      }

      //   if (Number(getCompanyBalance.amount) < Number(requestData?.amount)) {

      //     throw new HttpException(422, `Insufficient balance for creating this campaign.`);
      // }

      // const response = await axios.post(
      //   `${secret.TEN_DLC_API_PATH}/campaignBuilder`,
      //   payload,
      //   {
      //     headers: {
      //       'Authorization': this.basicAuthHeader,
      //       'Content-Type': 'application/json'
      //     }
      //   }
      // );

      await CampaignBrandModel.create(payload);

      await Billing.create({
        bill_no: await CommonHelper.generateUniqueTimeString(),
        user_uuid: userData.userUuid,
        company_uuid: userData.companyUuid,
        type: 'Campaign Brand',
        mode: 'Wallet',
        desc: `Campaign Brand Purchase`,
        amount: Number(requestData?.amount),
        total_amount: Number(requestData?.amount),
        payment_method_id: '',
        paid_date: new Date(moment().format("YYYY-MM-DD")),
        last_four_digit: '',
        brand: '',
        status: 'Completed',
        total_license: 0,
        purchase_detail: null,
        ip_address: requestData?.ip_address,
        user_agent: requestData?.user_agent
      });
      //console.log("response.data", response.data)
      return { message: "Campaign Brand created successfully." }

    } catch (error) {
      console.error('TCR Brand API Error:', error?.response?.data || error);
      throw new HttpException(422, `${error?.response?.data[0]?.description || error[0]?.description}`);
    }
  }

  public static async deleteCampaignBrand(requestData: IDeleteCampaignBrandRequest, userData: IUser): Promise<any> {

    try {

      // const response = await axios.delete(`${secret.TEN_DLC_API_PATH}/campaign/${requestData?.campaignId}`,
      //   {
      //     headers: {
      //       'Authorization': this.basicAuthHeader,
      //       'Content-Type': 'application/json'
      //     }
      //   }
      // );
      await CampaignBrandModel.deleteOne({ companyUuid: userData.companyUuid, campaignId: requestData?.campaignId });
      return { message: "Campaign Brand deleted successfully." }

    } catch (error) {
      console.error('TCR Brand API Error:', error?.response?.data || error);
      throw new HttpException(422, `${error?.response?.data[0]?.description || error[0]?.description}`);
    }
  }

  public static async addResellerBrand(requestData: IAddResellerBrandRequest, userData: IUser): Promise<any> {

    try {

      const payload = {
        companyName: requestData.companyName,
        phone: requestData.phone,
        email: requestData.email
      };

      const response = await axios.post(
        `${secret.TEN_DLC_API_PATH}/reseller`,
        payload,
        {
          headers: {
            'Authorization': this.basicAuthHeader,
            'Content-Type': 'application/json'
          }
        }
      );

      await ResellerModel.create({
        companyUuid: userData.companyUuid,
        creatorUuid: userData.userUuid,
        companyName: requestData.companyName,
        phone: requestData.phone,
        email: requestData.email,
        resellerId: response?.data?.resellerId,
        cspId: response?.data?.cspId
      });
      console.log("response.data", response.data)

      return { message: "Reseller created successfully." }

    } catch (error) {
      console.error('TCR Brand API Error:', error?.response?.data || error);

      // return res.status(500).json({
      //   status: false,
      //   message: 'Error calling TCR brand API',
      //   error: error?.response?.data || error.message
      // });
    }
  }

  public static async getAllEntityType(): Promise<any> {

    try {

      const response = await axios.get(`${secret.TEN_DLC_API_PATH}/enum/entityType`,
        {
          headers: {
            'Authorization': this.basicAuthHeader,
            'Content-Type': 'application/json'
          }
        }
      );
      console.log("response.data", response.data)

      return response.data

    } catch (error) {
      console.error('TCR Brand API Error:', error?.response?.data || error);

      // return res.status(500).json({
      //   status: false,
      //   message: 'Error calling TCR brand API',
      //   error: error?.response?.data || error.message
      // });
    }
  }

  public static async getUsecase(): Promise<any> {

    try {

      const response = await axios.get(`${secret.TEN_DLC_API_PATH}/enum/usecase`,
        {
          headers: {
            'Authorization': this.basicAuthHeader,
            'Content-Type': 'application/json'
          }
        }
      );
      console.log("response.data", response.data)

      return response.data

    } catch (error) {
      console.error('TCR Brand API Error:', error?.response?.data || error);
    }
  }

  public static async getMnoBrandQulificationUsecase(requestData: IMnoCampaignBrandUsecaseRequest): Promise<any> {

    try {

      const response = await axios.get(`${secret.TEN_DLC_API_PATH}/campaignBuilder/brand/${requestData?.brandId}/usecase/${requestData?.usecase}`,
        {
          headers: {
            'Authorization': this.basicAuthHeader,
            'Content-Type': 'application/json'
          }
        }
      );


      return response.data

    } catch (error) {
      console.error('TCR Brand API Error:', error?.response?.data || error);

      throw new HttpException(422, `${error?.response?.data[0]?.description || error[0]?.description}`);
    }
  }

  public static async getAllVertical(): Promise<any> {

    try {

      const response = await axios.get(`${secret.TEN_DLC_API_PATH}/enum/vertical`,
        {
          headers: {
            'Authorization': this.basicAuthHeader,
            'Content-Type': 'application/json'
          }
        }
      );
      console.log("response.data", response.data)

      return response.data

    } catch (error) {
      console.error('TCR Brand API Error:', error?.response?.data || error);

      // return res.status(500).json({
      //   status: false,
      //   message: 'Error calling TCR brand API',
      //   error: error?.response?.data || error.message
      // });
    }
  }

  public static async getCountry(): Promise<any> {

    try {

      const response = await axios.get(`${secret.TEN_DLC_API_PATH}/enum/usState`,
        {
          headers: {
            'Authorization': this.basicAuthHeader,
            'Content-Type': 'application/json'
          }
        }
      );
      console.log("response.data", response.data)

      return response.data

    } catch (error) {
      console.error('TCR Brand API Error:', error?.response?.data || error);

      // return res.status(500).json({
      //   status: false,
      //   message: 'Error calling TCR brand API',
      //   error: error?.response?.data || error.message
      // });
    }
  }

  public static async getstockExchange(): Promise<any> {

    try {

      const response = await axios.get(`${secret.TEN_DLC_API_PATH}/enum/mno`,
        {
          headers: {
            'Authorization': this.basicAuthHeader,
            'Content-Type': 'application/json'
          }
        }
      );
      console.log("response.data", response.data)

      return response.data

    } catch (error) {
      console.error('TCR Brand API Error:', error?.response?.data || error);

      // return res.status(500).json({
      //   status: false,
      //   message: 'Error calling TCR brand API',
      //   error: error?.response?.data || error.message
      // });
    }
  }


  public static async putWebhook(requestData: any): Promise<any> {

    try {

      const payload = {
        eventCategory: "CAMPAIGN", //CAMPAIGN,BRAND
        webhookEndpoint: "https://api-qa.mycountrymobile.com/api/v1/webhook/get-brand-campaign-event"
      };

      const response = await axios.put(
        `${secret.TEN_DLC_API_PATH}/webhook/subscription`,
        payload,
        {
          headers: {
            'Authorization': this.basicAuthHeader,
            'Content-Type': 'application/json'
          }
        }
      );
      console.log("response.data", response.data)

      return {
        success: true,
        message: "Webhook subscribed successfully",
        data: response.data
      }

    } catch (error) {
      console.error('TCR Brand API Error:', error?.response?.data || error);

      // return res.status(500).json({
      //   status: false,
      //   message: 'Error calling TCR brand API',
      //   error: error?.response?.data || error.message
      // });
    }
  }

  public static async getBrandList(requestData: any, userData: any): Promise<object> {
    try {
      const page = requestData.page || 1;
      const limit = requestData.limit || 10;
      const sort = requestData?.sort ? requestData?.sort : {
        key: "createdAt",
        desc: false
      };
      const sortBy = (sort?.key) ? (sort?.key == 'created_at') ? "createdAt" : sort?.key : "createdAt";
      const sortOrder = sort?.desc === undefined ? "DESC" : sort?.desc ? "DESC" : "ASC";
      const sortObj: any = {
        [sortBy]: sortOrder === "ASC" ? 1 : -1
      };

      let WhereCond = { companyUuid: userData?.companyUuid }

      const brand = await BrandModel.aggregate([
        { $match: WhereCond },
        //{ $project: {} }, 
        { $sort: sortObj },
        { $skip: (page - 1) * limit },
        { $limit: limit }
      ]);
      const totalItems = await BrandModel.countDocuments(WhereCond);
      const totalPages = Math.ceil(totalItems / limit);
      const response = {
        limit,
        currentPage: page,
        total: totalItems,
        totalPages,
        rows: brand,
      }
      return response;
    } catch (error) {
      throw new HttpException(422, `${error?.message}`);
    }
  }

  public static async getCampaignBrandList(requestData: any, userData: any): Promise<object> {
    try {
      const page = requestData.page || 1;
      const limit = requestData.limit || 10;
      const sort = requestData?.sort ? requestData?.sort : {
        key: "createdAt",
        desc: false
      };
      const sortBy = (sort?.key) ? (sort?.key == 'created_at') ? "createdAt" : sort?.key : "createdAt";
      const sortOrder = sort?.desc === undefined ? "DESC" : sort?.desc ? "DESC" : "ASC";
      const sortObj: any = {
        [sortBy]: sortOrder === "ASC" ? 1 : -1
      };

      let WhereCond = { companyUuid: userData?.companyUuid }

      const brand = await CampaignBrandModel.aggregate([
        { $match: WhereCond },
        //{ $project: {} }, 
        { $sort: sortObj },
        { $skip: (page - 1) * limit },
        { $limit: limit }
      ]);
      const totalItems = await CampaignBrandModel.countDocuments(WhereCond);
      const totalPages = Math.ceil(totalItems / limit);
      const response = {
        limit,
        currentPage: page,
        total: totalItems,
        totalPages,
        rows: brand,
      }
      return response;
    } catch (error) {
      throw new HttpException(422, `${error?.message}`);
    }
  }

  public static async tenDlcBrandVerified(requestData: any, userData: any): Promise<any> {
    try {
      const brand = await BrandModel.findOne({
        companyUuid: userData.companyUuid
      }).lean();

      return {
        verified: (brand && brand?.identityStatus === 'VERIFIED') ? true : false,
      };
    } catch (error) {
      throw new HttpException(422, `${error?.message}`);
    }
  }

  public static async getResellerBrandList(requestData: any, userData: any): Promise<object> {
    try {
      const page = requestData.page || 1;
      const limit = requestData.limit || 10;
      const sort = requestData?.sort ? requestData?.sort : {
        key: "createdAt",
        desc: false
      };
      const sortBy = (sort?.key) ? (sort?.key == 'created_at') ? "createdAt" : sort?.key : "createdAt";
      const sortOrder = sort?.desc === undefined ? "DESC" : sort?.desc ? "DESC" : "ASC";
      const sortObj: any = {
        [sortBy]: sortOrder === "ASC" ? 1 : -1
      };

      let WhereCond = { companyUuid: userData?.companyUuid }

      const brand = await ResellerModel.aggregate([
        { $match: WhereCond },
        //{ $project: {} }, 
        { $sort: sortObj },
        { $skip: (page - 1) * limit },
        { $limit: limit }
      ]);
      const totalItems = await ResellerModel.countDocuments(WhereCond);
      const totalPages = Math.ceil(totalItems / limit);
      const response = {
        limit,
        currentPage: page,
        total: totalItems,
        totalPages,
        rows: brand,
      }
      return response;
    } catch (error) {
      throw new HttpException(422, `${error?.message}`);
    }
  }

  public static async deleteResellerBrand(requestData: IDeleteResellerBrandRequest, userData: IUser): Promise<any> {

    try {

      const response = await axios.delete(`${secret.TEN_DLC_API_PATH}/reseller/${requestData?.resellerId}`,
        {
          headers: {
            'Authorization': this.basicAuthHeader,
            'Content-Type': 'application/json'
          }
        }
      );
      await ResellerModel.deleteOne({ companyUuid: userData.companyUuid, resellerId: requestData?.resellerId });
      return { message: "Reseller Brand deleted successfully." }

    } catch (error) {
      console.error('TCR Brand API Error:', error?.response?.data || error);
      throw new HttpException(422, `${error?.response?.data[0]?.description || error[0]?.description}`);
    }
  }

  public static async setIdentityStatus(requestData: ISetIdentityStatusRequest, userData: IUser): Promise<any> {

    try {
      if(requestData?.eventType==="BRAND_IDENTITY_STATUS_UPDATE"){

      await BrandModel.findOneAndUpdate(
        {
          brandId: requestData?.brandId,
        },
        {
          identityStatus: requestData?.brandIdentityStatus
        });
         return { message: "Brand identity status updated successfully." }
      }

    } catch (error) {
      console.error('Brand API Error:', error?.response?.data || error);
      throw new HttpException(422, `${error?.response?.data[0]?.description || error[0]?.description}`);
    }
  }

  public static async getConnectivityPartners(): Promise<any> {

    try {

      const response = await axios.get(`${secret.TEN_DLC_API_PATH}/enum/cnp`,
        {
          headers: {
            'Authorization': this.basicAuthHeader,
            'Content-Type': 'application/json'
          }
        }
      );
      console.log("response.data", response.data)

      return response.data

    } catch (error) {
      console.error('TCR Brand API Error:', error?.response?.data || error);
    }
  }



}
