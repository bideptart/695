"use strict";
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const BaseController_1 = __importDefault(require("../BaseController"));
const Company_1 = __importDefault(require("../../models/Company"));
const stripe_1 = __importDefault(require("stripe"));
const paginate_1 = require("../../utils/paginate");
const CommonHelper_1 = __importDefault(require("../../helpers/CommonHelper"));
const moment_1 = __importDefault(require("moment"));
const Billing_1 = __importDefault(require("../../models/Billing"));
const Card_1 = __importDefault(require("../../models/Card"));
const dotenv = require("dotenv");
dotenv.config();
class CardController extends BaseController_1.default {
    constructor() {
        super();
        this.cardList = this.cardList.bind(this);
        this.addCardDetail = this.addCardDetail.bind(this);
        this.setDefaultCard = this.setDefaultCard.bind(this);
        this.deleteCard = this.deleteCard.bind(this);
        this.addFundV2 = this.addFundV2.bind(this);
    }
    cardList(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess },
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const { uuid, company_uuid } = req.auth;
                let { limit = 25, page = '1', search = null, sort_col = "id", sort_dir = "DESC" } = req.body;
                limit = parseInt(limit !== null && limit !== void 0 ? limit : "25") || 25;
                const offset = (parseInt(page !== null && page !== void 0 ? page : "1") - 1) * limit;
                const queryOptions = {
                    where: { user_uuid: uuid, company_uuid: company_uuid },
                    limit,
                    offset,
                    order: sort_col ? [[sort_col, sort_dir]] : [],
                    attributes: {
                        exclude: ['id'], // Exclude company_uuid from the result
                    },
                };
                const response = yield Card_1.default.findAndCountAll(queryOptions);
                for (const card of response.rows) {
                    card.exp_month = yield CommonHelper_1.default.decrypt(card.exp_month);
                    card.exp_year = yield CommonHelper_1.default.decrypt(card.exp_year);
                }
                return _super.sendSuccess.call(this, res, 'Card list retrieved successfully', yield (0, paginate_1.paginate)(req, response, { limit, page: parseInt(page) }), 200);
            }
            catch (error) {
                return _super.sendError.call(this, res, error.message || "Card retrieving error");
            }
        });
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
    addCardDetail(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess },
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            try {
                const userData = req.auth;
                const requestData = req.body;
                const setAsDefault = Boolean((_a = requestData === null || requestData === void 0 ? void 0 : requestData.set_as_default) !== null && _a !== void 0 ? _a : false);
                const paymentMethodId = String((_b = requestData === null || requestData === void 0 ? void 0 : requestData.payment_method_id) !== null && _b !== void 0 ? _b : "").trim();
                let result = yield CommonHelper_1.default.saveCard(userData, paymentMethodId, true, setAsDefault);
                return (result.success === true) ? _super.sendSuccess.call(this, res, result.message) : _super.sendError.call(this, res, result.message);
            }
            catch (error) {
                return _super.sendError.call(this, res, error.message || "Something went wrong!");
            }
        });
    }
    setDefaultCard(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const userData = req.auth;
                const requestData = req.body;
                const stripeDetails = yield CommonHelper_1.default.getStripeDetails(userData === null || userData === void 0 ? void 0 : userData.company_uuid);
                let stripe = new stripe_1.default(stripeDetails.stripe_secret_key);
                const cardId = requestData === null || requestData === void 0 ? void 0 : requestData.card_id;
                if (!cardId) {
                    return _super.sendError.call(this, res, "Please provide a card ID");
                }
                const card = yield Card_1.default.findOne({ where: { card_id: cardId, company_uuid: userData === null || userData === void 0 ? void 0 : userData.company_uuid } });
                if (!card) {
                    return _super.sendError.call(this, res, "Card not found");
                }
                const getCompanyDetail = yield Company_1.default.findOne({ where: { uuid: userData === null || userData === void 0 ? void 0 : userData.company_uuid } });
                if (!(getCompanyDetail === null || getCompanyDetail === void 0 ? void 0 : getCompanyDetail.stripe_token)) {
                    return _super.sendError.call(this, res, "Invalid customer for this card");
                }
                const decryptedCardId = yield CommonHelper_1.default.decrypt(cardId);
                yield stripe.customers.update(getCompanyDetail === null || getCompanyDetail === void 0 ? void 0 : getCompanyDetail.stripe_token, {
                    invoice_settings: {
                        default_payment_method: decryptedCardId,
                    },
                });
                yield Card_1.default.update({
                    is_primary: 0
                }, {
                    where: { company_uuid: userData === null || userData === void 0 ? void 0 : userData.company_uuid }
                });
                yield Card_1.default.update({
                    is_primary: 1
                }, {
                    where: { card_id: cardId, company_uuid: userData === null || userData === void 0 ? void 0 : userData.company_uuid }
                });
                return _super.sendSuccess.call(this, res, "Card successfully set to primary");
            }
            catch (error) {
                return _super.sendError.call(this, res, error.message || "Something went wrong");
            }
        });
    }
    deleteCard(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const userData = req.auth;
                const requestData = req.body;
                const stripeDetails = yield CommonHelper_1.default.getStripeDetails(userData === null || userData === void 0 ? void 0 : userData.company_uuid);
                let stripe = new stripe_1.default(stripeDetails.stripe_secret_key);
                const card_id = requestData === null || requestData === void 0 ? void 0 : requestData.card_id;
                if (!card_id) {
                    return _super.sendError.call(this, res, "Please provide a card id");
                }
                const card = yield Card_1.default.findOne({ where: { card_id: card_id, company_uuid: userData === null || userData === void 0 ? void 0 : userData.company_uuid } });
                if (!card) {
                    return _super.sendError.call(this, res, "Card not found");
                }
                const companyDetail = yield Company_1.default.findOne({ where: { uuid: userData === null || userData === void 0 ? void 0 : userData.company_uuid } });
                if (!(companyDetail === null || companyDetail === void 0 ? void 0 : companyDetail.stripe_token)) {
                    return _super.sendError.call(this, res, "Invalid customer for this card");
                }
                const cardId = card === null || card === void 0 ? void 0 : card.card_id;
                const decryptedCardId = yield CommonHelper_1.default.decrypt(cardId);
                yield stripe.paymentMethods.detach(decryptedCardId);
                yield Card_1.default.destroy({ where: { card_id: card_id } });
                return _super.sendSuccess.call(this, res, "Card deleted successfully");
            }
            catch (error) {
                return _super.sendError.call(this, res, error.message || "Something went wrong");
            }
        });
    }
    addFundV2(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const request = req.body;
                const { uuid, company_uuid, email, first_name, last_name } = req.auth;
                const { type, charge_amount, payment_method_id, card_id } = request;
                let payment_method;
                let customer_id;
                const stripeDetails = yield CommonHelper_1.default.getStripeDetails(company_uuid);
                let stripe = new stripe_1.default(stripeDetails.stripe_secret_key);
                const getCompanyDetail = yield Company_1.default.findOne({ where: { uuid: company_uuid } });
                if (!getCompanyDetail) {
                    return _super.sendError.call(this, res, "Invalid company uuid!");
                }
                const cardExist = yield Card_1.default.findOne({ where: { user_uuid: uuid } });
                if (type == 'saved-card') {
                    const cardDetail = yield Card_1.default.findOne({ where: { uuid: card_id } });
                    if (!cardDetail) {
                        return _super.sendError.call(this, res, "Invalid card!");
                    }
                    payment_method = cardDetail.payment_method_id;
                }
                else {
                    payment_method = payment_method_id;
                }
                if (getCompanyDetail === null || getCompanyDetail === void 0 ? void 0 : getCompanyDetail.stripe_token) {
                    customer_id = getCompanyDetail === null || getCompanyDetail === void 0 ? void 0 : getCompanyDetail.stripe_token;
                    yield stripe.paymentMethods.attach(payment_method, { customer: customer_id });
                }
                else {
                    /* Create Customer */
                    const createCustomer = {
                        description: 'Create customer for MCM',
                        email: email,
                        name: `${first_name} ${last_name}`
                    };
                    const customer = yield stripe.customers.create(createCustomer);
                    yield getCompanyDetail.update({
                        stripe_token: customer === null || customer === void 0 ? void 0 : customer.id
                    });
                    customer_id = customer === null || customer === void 0 ? void 0 : customer.id;
                    // Attach the Payment Method to the Customer
                    yield stripe.paymentMethods.attach(payment_method, { customer: customer_id });
                    // Set the Payment Method as Default in new customer case
                    if (!cardExist) {
                        yield stripe.customers.update(customer_id, {
                            invoice_settings: {
                                default_payment_method: payment_method,
                            },
                        });
                    }
                }
                const paymentIntentPayload = {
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
                const paymentMethodDetail = yield stripe.paymentMethods.retrieve(payment_method);
                const totalAmount = (Number(getCompanyDetail.amount) + Number(charge_amount));
                const description = `Add Fund ${totalAmount}`;
                if (type == 'new-card') {
                    if (paymentMethodDetail.type === 'card' && paymentMethodDetail.card) {
                        const encryptedCardId = yield CommonHelper_1.default.encrypt(paymentMethodDetail.id);
                        const expMonth = yield CommonHelper_1.default.encrypt(paymentMethodDetail.card.exp_month.toString());
                        const expYear = yield CommonHelper_1.default.encrypt(paymentMethodDetail.card.exp_year.toString());
                        let card = yield Card_1.default.findOne({ where: { card_id: encryptedCardId } });
                        if (!card) {
                            yield Card_1.default.create({
                                user_uuid: uuid,
                                company_uuid: company_uuid,
                                card_id: encryptedCardId,
                                last4: paymentMethodDetail.card.last4,
                                payment_method_id: payment_method,
                                exp_month: expMonth,
                                exp_year: expYear,
                                brand: paymentMethodDetail.card.brand,
                                is_primary: (!cardExist) ? 1 : 0,
                                last_used: new Date((0, moment_1.default)().format("YYYY-MM-DD"))
                            });
                        }
                    }
                }
                const paymentIntent = yield stripe.paymentIntents.create(paymentIntentPayload);
                let responseObj = {};
                if (paymentIntent.status === 'succeeded') {
                    if (paymentMethodDetail.type === 'card' && paymentMethodDetail.card) {
                        yield Billing_1.default.create({
                            bill_no: yield CommonHelper_1.default.generateUniqueTimeString(),
                            user_uuid: uuid,
                            company_uuid: company_uuid,
                            type: 'Account Refill',
                            mode: 'Credit Card',
                            desc: description,
                            amount: charge_amount,
                            total_amount: charge_amount,
                            payment_method_id: payment_method,
                            paid_date: new Date((0, moment_1.default)().format("YYYY-MM-DD")),
                            last_four_digit: paymentMethodDetail.card.last4,
                            brand: paymentMethodDetail.card.brand,
                            status: 'completed',
                            total_license: 0,
                            ip_address: yield CommonHelper_1.default.getClientIp(req),
                            user_agent: (req === null || req === void 0 ? void 0 : req.headers['user-agent']) || 'Unknown',
                        });
                    }
                    responseObj = {
                        success: true,
                        payment_intent_id: paymentIntent.client_secret,
                    };
                    return _super.sendSuccess.call(this, res, responseObj);
                }
                else {
                    return _super.sendError.call(this, res, `Unexpected payment intent status: ${paymentIntent.status}`);
                }
            }
            catch (error) {
                return _super.sendError.call(this, res, error.message || "Payment processing error-A");
            }
        });
    }
}
exports.default = CardController;
