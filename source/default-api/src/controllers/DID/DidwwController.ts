import { Request, Response } from "express";
import BaseController from "../BaseController";
import axios, { AxiosResponse } from "axios";
import API_RESPONSE from "../../responses/globalResponse";
import { findDID, findDidNumber, HTTP_AGENT, placeDidOrder, addTrunk, releaseDidNumber, WW_HEADER, callDidwwGetRequest, WW_HEADER2 } from "../../helpers/didHelper";
import { ICity, IDid_WW, IOwned } from "@/interfaces/IDID";
import Company from "@/models/Company";
import { IAuth, IRequest } from "@/interfaces/IRequest";
import Stripe from "stripe";
import DIDNumber from "@/models/DIDNumber";
import { error } from "console";
import USER from "@/responses/userResponse";
import {
  buildMetadataListPatch,
  createPaymentIntent,
  updatePaymentIntentMetadata,
} from "@/helpers/stripeHelper";
import { addDays, formatDate } from "@/utils";
import { DID_WW_URL } from "@/config/wwConfig";
import User from "@/models/User";
import CommonHelper from "@/helpers/CommonHelper";
import { sleep } from "@/utils/commonUtils";
import Billing from "@/models/Billing";
import moment from "moment";
import { hasHtmlMarkup } from "@/utils/inputSecurity";

interface DIDGroup {
  id: string;
  type: string;
  attributes: {
    country_name: string;
    area_code: string;
    setup_price: string;
    monthly_price: string;
  };
}

interface DIDResponse {
  data: DIDGroup[];
}

export default class DidwwController extends BaseController {
    constructor() {
        super();
        /* Routers hand these methods to Express unbound, so anything reaching
           `this` throws at request time. Bind once here. */
        const proto = Object.getPrototypeOf(this);
        for (const name of Object.getOwnPropertyNames(proto)) {
            if (name === "constructor") continue;
            const fn = (this as any)[name];
            if (typeof fn === "function") (this as any)[name] = fn.bind(this);
        }
    }


  public async groupTypes(req: Request, res: Response): Promise<any> {
    const response: AxiosResponse<any> = await axios.get(
      `${DID_WW_URL}did_group_types `,
      {
        headers: WW_HEADER,
        httpAgent: HTTP_AGENT
      }
    );

    const information = response.data.data;

    return super.sendSuccess(res, API_RESPONSE.SUCCESS, { rows: information });
  }

  public async countryList(req: Request, res: Response): Promise<any> {
    try {
      const response: AxiosResponse<any> = await axios.get(
        `${DID_WW_URL}countries`,
        {
          headers: WW_HEADER,
        }
      );

      const countries = response.data.data as unknown as Array<{
        attributes: {
          name: string;
          iso: string;
        }
      }>;

      const desiredCountries = ['United States', 'Canada', 'United Kingdom'];

      const filteredCountries = countries.filter(country =>
        desiredCountries.includes(country.attributes.name) ||
        desiredCountries.includes(country.attributes.iso)
      );

      return super.sendSuccess(res, API_RESPONSE.SUCCESS, filteredCountries);
    } catch (error: any) {
      if (axios.isAxiosError(error)) {
        const status = error.response?.status || 'No status';
        const data = error.response?.data || error.message || 'Unknown Axios error';

        console.error("Axios Error (countryList):", status, data);

        return super.sendError(res, `Axios Error: ${JSON.stringify(data)}`);
      }

      console.error("Unhandled Error (countryList):", error);
      return super.sendError(res, "Unhandled error occurred while fetching country list.");
    }
  }
  public async countryListNEW(req: Request, res: Response): Promise<any> {
    try {
      const response: AxiosResponse<any> = await axios.post(
        `${DID_WW_URL}country`,
        {
          headers: WW_HEADER2,
        }
      );
      return super.sendSuccess(res, API_RESPONSE.SUCCESS, response.data);
    } catch (error: any) {
      if (axios.isAxiosError(error)) {
        const status = error.response?.status || 'No status';
        const data = error.response?.data || error.message || 'Unknown Axios error';

        console.error("Axios Error (countryList):", status, data);

        return super.sendError(res, `Axios Error: ${JSON.stringify(data)}`);
      }

      console.error("Unhandled Error (countryList):", error);
      return super.sendError(res, "Unhandled error occurred while fetching country list.");
    }
  }


  public async regionList(req: Request, res: Response): Promise<any> {
    const { country_id } = req.query as unknown as IDid_WW;
    const response: AxiosResponse<any> = await axios.get(
      `${DID_WW_URL}regions`,
      {
        headers: WW_HEADER,
        params: {
          "filter[country.id]": country_id,
        },
      }
    );
    const regions = response.data.data;
    return super.sendSuccess(res, API_RESPONSE.SUCCESS, { rows: regions });
  }
  public async regionListNEW(req: Request, res: Response): Promise<any> {
    const { country_id } = req.query as unknown as IDid_WW;
    const response: AxiosResponse<any> = await axios.get(
      `${DID_WW_URL}region`,
      {
        headers: WW_HEADER2,
        params: {
          "filter[country.id]": country_id,
        },
      }
    );
    const regions = response.data.data;
    return super.sendSuccess(res, API_RESPONSE.SUCCESS, { rows: regions });
  }

  public async cityList(req: Request, res: Response) {
    const { country_id, region_id = null } = req.query as unknown as ICity;

    const params = {
      "filter[country.id]": country_id,
    } as any;

    if (region_id) {
      params["filter[region.id]"] = region_id;
    }
    axios
      .get(`${DID_WW_URL}cities`, {
        headers: WW_HEADER,
        params,
      })
      .then((_data) => {
        const cities = _data.data.data;
        return super.sendSuccess(res, API_RESPONSE.SUCCESS, { rows: cities });
      })
      .catch((error) => {
        return super.sendSuccess(res, "Unable to retrieve city list");
      });
  }

  public async areaList(req: Request, res: Response) {
    const {
      country_id,
      city_id = null,
      name = null,
    } = req.query as unknown as IOwned;

    const params = {
      "filter[country.id]": country_id,
    } as any;

    if (city_id) {
      params["id"] = city_id;
    }

    if (name) {
      params["name"] = name;
    }

    axios
      .get(`${DID_WW_URL}areas`, {
        headers: WW_HEADER,
        params,
      })
      .then((_data) => {
        const cities = _data.data.data;
        return super.sendSuccess(res, "Area list retrieved successfully", { rows: cities });
      })
      .catch((error) => {
        return super.sendSuccess(res, "Unable to retrieved area list");
      });
  }

  public async owned(req: Request, res: Response) {
    const {
      country_id,
      city_id,
      region_id,
      group_id,
      number,
      awaiting_registration = "N",
    } = req.query as unknown as IOwned;

    const params = {
      "filter[country.id]": country_id,
    } as any;

    if (region_id) {
      params["filter[region.id]"] = region_id;
    }

    if (city_id) {
      params["filter[city.id]"] = city_id;
    }

    if (group_id) {
      params["filter[did_group.id]"] = group_id;
    }

    if (number) {
      params["number"] = number;
    }

    //awaiting_registration,pending_removal
    const response: AxiosResponse<DIDResponse> = await axios.get(
      `${DID_WW_URL}dids`,
      {
        headers: WW_HEADER,
        params,
      }
    );

    const ownedNumbers = response.data.data;
    return super.sendSuccess(res, API_RESPONSE.SUCCESS, { rows: ownedNumbers });
  }

  public async groupList(req: Request, res: Response): Promise<any> {
    const { is_available, country_id, city_id, region_id, prefix_id, group_id } =
      req.query as unknown as IOwned;

    const params: any = {};
    if (is_available) {
      params["filter[did_group.is_available]"] = is_available === "Y";
    }

    if (country_id) {
      params["filter[country.id]"] = country_id;
    }

    if (city_id) {
      params["filter[city.id]"] = city_id;
    }

    if (region_id) {
      params["filter[region.id]"] = region_id;
    }

    if (prefix_id) {
      params["filter[nanpa_prefix.id]"] = prefix_id;
    }

    if (group_id) {
      params["filter[did_group_type.id]"] = group_id;
    }

    const response: AxiosResponse<any> = await axios.get(
      `${DID_WW_URL}did_groups`,
      {
        headers: WW_HEADER,
        params,
      }
    );

    const information = response.data.data;

    return super.sendSuccess(res, API_RESPONSE.SUCCESS, { rows: information });
  }

  public async list(req: Request, res: Response): Promise<any> {
    const {
      country_id,
      city_id,
      awaiting_registration = "N",
    } = req.query as {
      country_id: string;
      city_id: string;
      awaiting_registration: string;
    };
    //awaiting_registration,pending_removal
    const response: AxiosResponse<DIDResponse> = await axios.get(
      `${DID_WW_URL}dids`,
      {
        headers: WW_HEADER,
        params: {
          "filter[country.id]": country_id,
          "filter[region.id]": city_id,
          "filter[awaiting_registration]": awaiting_registration === "Y",
        },
      }
    );

    const didNumbers = response.data.data;
    return super.sendSuccess(res, API_RESPONSE.SUCCESS, { rows: didNumbers });
  }

  public async createOrder(req: IRequest, res: Response) {
    let errorMessage: string = "";
    let errorCount: number = 0;
    let successCount: number = 0;
    const userData: any = req.auth;

    const { email, company_uuid, uuid: user_uuid } = req.auth as IAuth;

    const requestedData = req.body;

    if (hasHtmlMarkup(requestedData?.name)) {
      return super.sendError(res, "DID name cannot contain HTML markup.");
    }

    if (requestedData?.type && requestedData?.type == 'stripe') {
      const didIds = requestedData?.did_ids;

      const getCompanyDetails: any = await Company.findOne({
        where: { uuid: company_uuid },
        attributes: ["licenses", "plan_uuid", "amount", "plan_duration", "stripe_token"]
      });

      let saveCard: any = await CommonHelper.saveCard(userData, requestedData?.payment_method_id, (requestedData?.save ?? false));
      let caller_ids = [];
      for (const currentDidId of didIds) {
        let findValue = await findDID(currentDidId);
        caller_ids.push(findValue?.number);
      }
      if (didIds?.length > 0 && getCompanyDetails) {
        const placeOrder = await createPaymentIntent(
          Number(requestedData?.amount) * 100,
          "usd",
          saveCard?.customer_id ?? "",
          requestedData.payment_method_id,
          {
            purpose: 'DID Purchase',
            triggered_by: 'did_purchase',
            user_uuid: user_uuid,
            did_ids: didIds.join(','),
            company_uuid: company_uuid,
            cost: Number(requestedData?.amount),
            notification_message: `You've successfully purchased DID${caller_ids.length > 1 ? 's' : ''}: ${caller_ids.join(", ")}.You're all set!`
          },
          company_uuid,
        );
        if (placeOrder.success) {
          let paymentResponse = placeOrder.data as Stripe.PaymentIntent;
          let responsePayload: any = {
            success: false,
            message: "",
            requires_action: false,
            payment_intent: null
          }
          if (paymentResponse.status === "succeeded" || paymentResponse.status === 'requires_action') {
            responsePayload.success = true;
            responsePayload.message = "Payment Intent created successfully"
            responsePayload.requires_action = (paymentResponse.status === 'requires_action') ? true : false
            responsePayload.payment_intent = paymentResponse.client_secret;

            let didProcessObj = {
              company_uuid,
              user_uuid,
              requestedData
            }
            if (paymentResponse.status === "succeeded") {
              let didResult = await CommonHelper.buyDidProcess(didIds, didProcessObj);
              const createdDidUuids = Array.isArray(didResult?.created_dids)
                ? didResult.created_dids
                  .map((did: any) => String(did?.uuid ?? "").trim())
                  .filter(Boolean)
                : [];

              const resolvedPaymentIntentId = String(
                paymentResponse?.id ?? paymentResponse?.client_secret ?? "",
              ).trim().split("_secret_")[0];

              if (resolvedPaymentIntentId && createdDidUuids.length > 0) {
                const metadataPatch = buildMetadataListPatch(
                  "dispute_did_uuids",
                  createdDidUuids,
                );

                const metadataUpdate = await updatePaymentIntentMetadata(
                  resolvedPaymentIntentId,
                  metadataPatch,
                  company_uuid,
                );

                if (!metadataUpdate.success) {
                  console.error(
                    `Failed to save DID dispute metadata for payment intent ${resolvedPaymentIntentId}:`,
                    metadataUpdate.message,
                  );
                }
              }

              if (didResult.success === true) { successCount++; }

              // const stripe = new Stripe(stripeSecretKey);
              // const paymentMethodDetail: any = await stripe.paymentMethods.retrieve(requestedData.payment_method_id);
              // await Billing.create({
              //   bill_no: await CommonHelper.generateUniqueTimeString(),
              //   user_uuid: user_uuid,
              //   company_uuid: company_uuid,
              //   type: 'Account Refill',
              //   mode: 'Credit Card',
              //   desc: `DID Purchase`,
              //   amount: requestedData?.amount,
              //   total_amount: requestedData?.amount,
              //   payment_method_id: requestedData.payment_method_id,
              //   paid_date: new Date(moment().format("YYYY-MM-DD")),
              //   last_four_digit: paymentMethodDetail.card.last4,
              //   brand: paymentMethodDetail.card.brand,
              //   status: 'completed',
              //   total_license: 0
              // });
            } else {
              responsePayload.didProcessObj = didProcessObj;
              successCount++;
            }

            // Process after all operations
            if (successCount > 0 && errorCount === 0) {
              return super.sendSuccess(res, API_RESPONSE.SUCCESS, responsePayload);
            } else if (errorCount > 0) {
              const addCost = 0.0;
              const companyAmount = await Company.findOne({
                where: { uuid: company_uuid },
                attributes: ["amount"],
              });
              await Company.update(
                { amount: (companyAmount?.amount ?? 0) + addCost },
                { where: { uuid: company_uuid } }
              );

              if (successCount > 0) {
                return super.sendSuccess(res, API_RESPONSE.SUCCESS, {
                  errorCount,
                  errorMessage,
                  successCount,
                });
              } else {
                return super.sendError(res, "Unable to create order", {
                  errorMessage,
                  successCount,
                });
              }
            }
          } else {
            return super.sendError(res, paymentResponse.last_payment_error?.message || USER.PAYMENT_FAILURE);
          }
        } else {
          return super.sendError(res, placeOrder?.message ?? USER.PAYMENT_FAILURE);
        }
        // } else {
        //   return super.sendError(res, USER.PRICE_MISMATCH);
        // }
      }
    }
    return super.sendSuccess(res, API_RESPONSE.SUCCESS);
  }

  public async buyFreeVirtualNumber(data: any) {
    let responseObj = {};
    let company_uuid = data.company_uuid;
    let didIds = data.didIds;
    let user_uuid = data.user_uuid;
    const getCompanyDetails: any = await Company.findOne({
      where: { uuid: company_uuid },
      attributes: ["licenses", "plan_uuid", "amount", "plan_duration", "stripe_token"]
    });

    if (didIds?.length > 0 && getCompanyDetails) {
      for (const currentDidId of didIds) {
        try {
          // Check availability
          const findValue = await findDID(currentDidId);
          // Place order
          const orderValue = await placeDidOrder(findValue.id, findValue.sku);
          await sleep(1000);

          if (orderValue?.data?.id) {
            const responseDidFilter = await callDidwwGetRequest(`?filter[order.id]=${orderValue?.data?.id}`);

            const didUniqueId = responseDidFilter?.data?.[0]?.id;
            const didNumber = responseDidFilter?.data?.[0]?.attributes.number;

            if (!didNumber) {
              // return "We're unable to process the purchase for this DID number"
              responseObj = {
                success: false,
                message: "We're unable to process the purchase for this DID number",
              }
            }

            const addTrunkValue = await addTrunk(didUniqueId);
          }

          responseObj = {
            success: true,
            message: API_RESPONSE.SUCCESS,
            data: findValue,
          }
          return responseObj;
        } catch (error: any) {
          responseObj = {
            success: true,
            message: error?.message,
          }
          return responseObj
        }
      }
    }
  }




  public async AvailableSingleDid(req: Request, res: Response): Promise<any> {
    const { did_id } = req.query as unknown as IOwned;
    const response = await findDID(did_id ?? "");
    if (response) {
    }
  }

  public async AvailableDidNumbers(req: Request, res: Response): Promise<any> {
    const { needs_registration, country_id, city_id, region_id, prefix_id = null, number_contains = null, group_id = null } =
      req.query as unknown as IOwned;
    const params: any = {};

    if (group_id) {
      params["filter[did_group.id]"] = group_id;
    }

    if (country_id) {
      params["filter[country.id]"] = country_id;
    }

    if (city_id) {
      params["filter[city.id]"] = city_id;
    }

    if (region_id) {
      params["filter[region.id]"] = region_id;
    }

    if (prefix_id) {
      params["filter[nanpa_prefix.id]"] = prefix_id;
    }

    if (needs_registration) {
      params["filter[did_group.needs_registration]"] = needs_registration === "Y";
    }

    const response: AxiosResponse<any> = await axios.get(
      `${DID_WW_URL}available_dids`,
      {
        headers: WW_HEADER,
        params,
      }
    );

    const information = response.data.data;

    return super.sendSuccess(res, API_RESPONSE.SUCCESS, { rows: information });
  }

  public async deleteDIDNumber(req: IRequest, res: Response): Promise<any> {
    let { did_number } = req.params as { did_number: string | null | undefined };
    if (did_number) {
      did_number = did_number.replace(/\D/g, "")
      const fetchedId = await findDidNumber(did_number);
      await releaseDidNumber(fetchedId);
      await DIDNumber.update({ deleted_at: new Date(), forward_call_actions: null, settings: null }, { where: { did_number } });
      await User.update(
        { caller_id: null },  // Setting caller_id to null
        { where: { caller_id: did_number } } // Matching records
      );

      return super.sendSuccess(res, "DID released successfully.")
    }
    return super.sendError(res, "Invalid request")
  }
}
