import { Request, Response } from "express";
import BaseController from "../BaseController";
import PaymentMethod from "../../models/PaymentMethod";
import Company from "@/models/Company";
import { IRequest, IAuth } from "../../interfaces/IRequest";
import Stripe from "stripe";
import { custom } from "joi";
import { IQuery } from "@/interfaces/IQuery";
import API_RESPONSE from "@/responses/globalResponse";
import { paginate } from "@/utils/paginate";
import CommonHelper from "@/helpers/CommonHelper";
import stripe from "stripe";
import moment from "moment";
import Billing from "@/models/Billing";
import Card from "@/models/Card";
const dotenv = require("dotenv");

dotenv.config();

export default class CardController extends BaseController {

  constructor() {
    super();
    this.cardList = this.cardList.bind(this);
    this.addCardDetail = this.addCardDetail.bind(this);
    this.setDefaultCard = this.setDefaultCard.bind(this);
    this.deleteCard = this.deleteCard.bind(this);
    this.addFundV2 = this.addFundV2.bind(this);
  }
	
  public async cardList(req: IRequest, res: Response): Promise<object | Array<Object>> {
    try {

      const { uuid, company_uuid } = req.auth as IAuth;

      let { limit = 25, page = '1', search = null, sort_col = "id", sort_dir = "DESC" }: any = req.body;
      limit = parseInt(limit ?? "25") || 25;
      const offset = (parseInt(page ?? "1") - 1) * limit;

      const queryOptions = {
        where: { user_uuid: uuid, company_uuid: company_uuid },
        limit,
        offset,
        order: sort_col ? [[sort_col, sort_dir]] : [],
        attributes: {
          exclude: ['id'], // Exclude company_uuid from the result
        },
      } as IQuery;
      const response: any = await Card.findAndCountAll(queryOptions);
      for (const card of response.rows) {
        card.exp_month = await CommonHelper.decrypt(card.exp_month);
        card.exp_year = await CommonHelper.decrypt(card.exp_year);
      }
      return super.sendSuccess(res, 'Card list retrieved successfully', await paginate(req, response, { limit, page: parseInt(page) }), 200);
    } catch (error: any) {
      return super.sendError(res, error.message || "Card retrieving error");
    }
  }

  // public async addCardDetail(req: IRequest, res: Response): Promise<object | Array<Object>> {
  //   try {
  //     const userData: any = req.auth;
  //     const requestData = req.body;
  //     let cardDetail: any;
  //     const card_token = requestData?.card_token;
  //     let customerIsNew: boolean = false;
  //     let stripe = new Stripe(stripeSecretKey);

  //     if (!card_token) { return super.sendError(res, "Please provide card token"); }

  //     const paymentCustomerToken = await Company.findOne({ where: { uuid: userData?.company_uuid } });

  //     if (!paymentCustomerToken?.stripe_token) {
  //       customerIsNew = true;
  //       // Create new customer in Stripe
  //       const createCustomer = {
  //         description: "Create customer for phone nextere",
  //         email: userData?.email,
  //         name: `${userData?.first_name} ${userData?.last_name}`,
  //         source: card_token,
  //       };
  //       let customer: any = await stripe.customers.create(createCustomer);
  //       cardDetail = await stripe.customers.retrieveSource(
  //         customer.id,
  //         customer.default_source
  //       );
  //       await Company.update({ stripe_token: customer.id }, { where: { uuid: userData?.company_uuid } });
  //     } else {
  //       cardDetail = await stripe.customers.createSource(
  //         paymentCustomerToken?.stripe_token,
  //         { source: card_token }
  //       );
  //     }

  //     let defaultSource: any;
  //     let expiryMonth: any;
  //     let expiryYear: any;

  //     if (paymentCustomerToken?.stripe_token) {
  //       defaultSource = cardDetail.id
  //       expiryMonth = cardDetail.exp_month
  //       expiryYear = cardDetail.exp_year
  //     } else {
  //       defaultSource = cardDetail.id
  //       expiryMonth = cardDetail.exp_month
  //       expiryYear = cardDetail.exp_year
  //     }

  //     // Encrypt card details before storing
  //     const cardId = await CommonHelper.encrypt(defaultSource);
  //     const expMonth = await CommonHelper.encrypt(expiryMonth);
  //     const expYear = await CommonHelper.encrypt(expiryYear);

  //     let card = await Card.findOne({ where: { card_id: cardId } });
  //     if (!card) {
  //       card = await Card.create({
  //         card_id: cardId,
  //         user_uuid: userData.uuid,
  //         company_uuid: userData?.company_uuid,
  //         last4: cardDetail.last4,
  //         exp_month: expMonth,
  //         exp_year: expYear,
  //         brand: cardDetail.brand,
  //         is_primary: (customerIsNew) ? 1 : 0
  //       });
  //     }

  //     return super.sendSuccess(res, "Card added successfully");

  //   } catch (error: any) {
  //     return super.sendError(res, error.message || "Something went wrong!");
  //   }
  // }

  public async addCardDetail(req: IRequest, res: Response): Promise<object | Array<Object>> {
    try {
      const userData: any = req.auth;
      const requestData = req.body;
      const setAsDefault = Boolean(requestData?.set_as_default ?? false);
      const paymentMethodId = String(requestData?.payment_method_id ?? "").trim();

      let result: any = await CommonHelper.saveCard(userData, paymentMethodId, true, setAsDefault);
      return (result.success === true) ? super.sendSuccess(res, result.message) : super.sendError(res, result.message);

    } catch (error: any) {
      return super.sendError(res, error.message || "Something went wrong!");
    }
  }


  public async setDefaultCard(req: IRequest, res: Response): Promise<object | Array<Object>> {
    try {
      const userData: any = req.auth;
      const requestData = req.body;
      const stripeDetails = await CommonHelper.getStripeDetails(userData?.company_uuid);
      let stripe = new Stripe(stripeDetails.stripe_secret_key);

      const cardId = requestData?.card_id;
      if (!cardId) { return super.sendError(res, "Please provide a card ID"); }

      const card = await Card.findOne({ where: { card_id: cardId, company_uuid: userData?.company_uuid } });
      if (!card) { return super.sendError(res, "Card not found"); }

      const getCompanyDetail = await Company.findOne({ where: { uuid: userData?.company_uuid } });
      if (!getCompanyDetail?.stripe_token) {
        return super.sendError(res, "Invalid customer for this card");
      }

      const decryptedCardId = await CommonHelper.decrypt(cardId);

      await stripe.customers.update(getCompanyDetail?.stripe_token!, {
        invoice_settings: {
          default_payment_method: decryptedCardId,
        },
      });

      await Card.update(
        {
          is_primary: 0
        },
        {
          where: { company_uuid: userData?.company_uuid }
        }
      );

      await Card.update(
        {
          is_primary: 1
        },
        {
          where: { card_id: cardId, company_uuid: userData?.company_uuid }
        }
      );

      return super.sendSuccess(res, "Card successfully set to primary");
    } catch (error: any) {
      return super.sendError(res, error.message || "Something went wrong");
    }
  }

  public async deleteCard(req: IRequest, res: Response): Promise<object | Array<Object>> {
    try {
      const userData: any = req.auth;
      const requestData = req.body;
      const stripeDetails = await CommonHelper.getStripeDetails(userData?.company_uuid);
      let stripe = new Stripe(stripeDetails.stripe_secret_key);

      const card_id = requestData?.card_id;
      if (!card_id) { return super.sendError(res, "Please provide a card id"); }

      const card = await Card.findOne({ where: { card_id: card_id, company_uuid: userData?.company_uuid } });
      if (!card) { return super.sendError(res, "Card not found"); }

      const companyDetail = await Company.findOne({ where: { uuid: userData?.company_uuid } });
      if (!companyDetail?.stripe_token) {
        return super.sendError(res, "Invalid customer for this card");
      }

      const cardId: any = card?.card_id;
      const decryptedCardId = await CommonHelper.decrypt(cardId);
      await stripe.paymentMethods.detach(decryptedCardId);

      await Card.destroy({ where: { card_id: card_id } });
      return super.sendSuccess(res, "Card deleted successfully");
    } catch (error: any) {
      return super.sendError(res, error.message || "Something went wrong");
    }
  }

  public async addFundV2(req: IRequest, res: Response): Promise<object> {
    try {
      const request = req.body;
      const { uuid, company_uuid, email, first_name, last_name } = req.auth as IAuth;
      const { type, charge_amount, payment_method_id, card_id } = request;
      let payment_method: string;
      let customer_id: string;
      const stripeDetails = await CommonHelper.getStripeDetails(company_uuid);
      let stripe = new Stripe(stripeDetails.stripe_secret_key);
      const getCompanyDetail = await Company.findOne({ where: { uuid: company_uuid } });
      if (!getCompanyDetail) { return super.sendError(res, "Invalid company uuid!"); }
      const cardExist = await Card.findOne({ where: { user_uuid: uuid } });

      if (type == 'saved-card') {
        const cardDetail = await Card.findOne({ where: { uuid: card_id } });
        if (!cardDetail) { return super.sendError(res, "Invalid card!"); }
        payment_method = cardDetail.payment_method_id;
      } else {
        payment_method = payment_method_id;
      }

      if (getCompanyDetail?.stripe_token) {
        customer_id = getCompanyDetail?.stripe_token

        await stripe.paymentMethods.attach(
          payment_method,
          { customer: customer_id }
        );

      } else {
        /* Create Customer */
        const createCustomer = {
          description: 'Create customer for MCM',
          email: email,
          name: `${first_name} ${last_name}`
        };
        const customer = await stripe.customers.create(createCustomer);
        await getCompanyDetail.update({
          stripe_token: customer?.id
        });
        customer_id = customer?.id;

        // Attach the Payment Method to the Customer
        await stripe.paymentMethods.attach(
          payment_method,
          { customer: customer_id }
        );

        // Set the Payment Method as Default in new customer case
        if (!cardExist) {
          await stripe.customers.update(customer_id, {
            invoice_settings: {
              default_payment_method: payment_method,
            },
          });
        }
      }

      const paymentIntentPayload: Stripe.PaymentIntentCreateParams = {
        amount: charge_amount * 100, // amount in cents
        currency: 'usd',
        customer: customer_id,
        payment_method: payment_method,
        confirm: true,
        automatic_payment_methods: {
          enabled: true,
          allow_redirects: 'never',
        },
      };

      const paymentMethodDetail = await stripe.paymentMethods.retrieve(payment_method);

      const totalAmount = (Number(getCompanyDetail.amount) + Number(charge_amount));
      const description = `Add Fund ${totalAmount}`;
      if (type == 'new-card') {
        if (paymentMethodDetail.type === 'card' && paymentMethodDetail.card) {
          const encryptedCardId = await CommonHelper.encrypt(paymentMethodDetail.id);
          const expMonth = await CommonHelper.encrypt(paymentMethodDetail.card.exp_month.toString());
          const expYear = await CommonHelper.encrypt(paymentMethodDetail.card.exp_year.toString());

          let card = await Card.findOne({ where: { card_id: encryptedCardId } });

          if (!card) {
            await Card.create({
              user_uuid: uuid,
              company_uuid: company_uuid,
              card_id: encryptedCardId,
              last4: paymentMethodDetail.card.last4,
              payment_method_id: payment_method,
              exp_month: expMonth,
              exp_year: expYear,
              brand: paymentMethodDetail.card.brand,
              is_primary: (!cardExist) ? 1 : 0,
              last_used: new Date(moment().format("YYYY-MM-DD"))
            });
          }
        }
      }

      const paymentIntent = await stripe.paymentIntents.create(paymentIntentPayload);
      let responseObj: any = {};
      if (paymentIntent.status === 'succeeded') {
        if (paymentMethodDetail.type === 'card' && paymentMethodDetail.card) {
          await Billing.create({
            bill_no: await CommonHelper.generateUniqueTimeString(),
            user_uuid: uuid,
            company_uuid: company_uuid,
            type: 'Account Refill',
            mode: 'Credit Card',
            desc: description,
            amount: charge_amount,
            total_amount: charge_amount,
            payment_method_id: payment_method,
            paid_date: new Date(moment().format("YYYY-MM-DD")),
            last_four_digit: paymentMethodDetail.card.last4,
            brand: paymentMethodDetail.card.brand,
            status: 'completed',
            total_license: 0,
            ip_address: await CommonHelper.getClientIp(req),
            user_agent: req?.headers['user-agent'] || 'Unknown',
          });
        }
        responseObj = {
          success: true,
          payment_intent_id: paymentIntent.client_secret,
        }
        return super.sendSuccess(
          res,
          responseObj
        );
      } else {
        return super.sendError(res, `Unexpected payment intent status: ${paymentIntent.status}`);
      }

    } catch (error: any) {
      return super.sendError(res, error.message || "Payment processing error-A");
    }
  }
}
