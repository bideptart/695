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
exports.saveCard = exports.listSavedCards = exports.listPayments = exports.cancelSubscription = exports.createSubscription = exports.cancelPaymentIntent = exports.capturePaymentIntent = exports.refundPayment = exports.parseMetadataList = exports.buildMetadataListPatch = exports.updatePaymentIntentMetadata = exports.retrievePaymentIntent = exports.createPaymentIntent = exports.getCustomer = exports.createCustomer = void 0;
const stripe_1 = __importDefault(require("stripe"));
const CommonHelper_1 = __importDefault(require("../helpers/CommonHelper"));
const dotenv = require("dotenv");
dotenv.config();
const getStripeClient = (company_uuid) => __awaiter(void 0, void 0, void 0, function* () {
    var _a;
    if (!company_uuid) {
        throw new Error("company_uuid is required.");
    }
    const stripeDetails = yield CommonHelper_1.default.getStripeDetails(company_uuid);
    const stripeSecretKey = String((_a = stripeDetails === null || stripeDetails === void 0 ? void 0 : stripeDetails.stripe_secret_key) !== null && _a !== void 0 ? _a : "").trim();
    if (!stripeSecretKey) {
        throw new Error(`Stripe secret key not found for company_uuid: ${company_uuid}`);
    }
    return new stripe_1.default(stripeSecretKey);
});
const createCustomer = (email_1, name_1, ...args_1) => __awaiter(void 0, [email_1, name_1, ...args_1], void 0, function* (email, name, metadata = {}, company_uuid) {
    try {
        const stripe = yield getStripeClient(company_uuid);
        const params = { email };
        if (name)
            params.name = name;
        if (metadata)
            params.metadata = metadata;
        const customer = yield stripe.customers.create(params);
        return { success: true, data: customer };
    }
    catch (error) {
        return { success: false, message: `Failed to list payments: ${error.message}` };
    }
});
exports.createCustomer = createCustomer;
const getCustomer = (customerId, company_uuid) => __awaiter(void 0, void 0, void 0, function* () {
    const stripe = yield getStripeClient(company_uuid);
    const customer = yield stripe.customers.retrieve(customerId);
    return customer;
});
exports.getCustomer = getCustomer;
const createPaymentIntent = (amount_1, currency_1, customer_1, payment_method_1, ...args_1) => __awaiter(void 0, [amount_1, currency_1, customer_1, payment_method_1, ...args_1], void 0, function* (amount, currency, customer, payment_method, metadata = {}, company_uuid, autoDebit = false, requestOptions, intentOptions = {}) {
    var _a, _b;
    let response = {};
    try {
        // Normalize amount (string | number → integer cents)
        const normalizedAmount = Math.round(typeof amount === 'string' ? parseFloat(amount) : amount);
        if (!Number.isInteger(normalizedAmount) || normalizedAmount <= 0) {
            return {
                success: false,
                message: "Invalid amount. Amount must be a positive integer in cents."
            };
        }
        const resolvedCompanyUuid = String((_b = (_a = company_uuid !== null && company_uuid !== void 0 ? company_uuid : metadata === null || metadata === void 0 ? void 0 : metadata.company_uuid) !== null && _a !== void 0 ? _a : metadata === null || metadata === void 0 ? void 0 : metadata.company_id) !== null && _b !== void 0 ? _b : "").trim();
        if (!resolvedCompanyUuid) {
            return {
                success: false,
                message: "company_uuid is required to create payment intent."
            };
        }
        const stripe = yield getStripeClient(resolvedCompanyUuid);
        const { manualCapture = false, paymentMethodTypes = ["card"], } = intentOptions;
        const paymentIntentPayload = autoDebit
            ? {
                amount: normalizedAmount,
                currency,
                customer,
                payment_method,
                confirm: true,
                off_session: true,
                metadata,
            }
            : Object.assign({ amount: normalizedAmount, // Amount should come from the request (req.body)
                currency, // Currency should come from the request
                customer, // Associate the paymentIntent with the customer
                payment_method, confirm: true, setup_future_usage: 'off_session', use_stripe_sdk: true, metadata: metadata }, (manualCapture
                ? {
                    capture_method: "manual",
                    payment_method_types: paymentMethodTypes,
                }
                : {
                    automatic_payment_methods: {
                        enabled: true,
                        allow_redirects: 'never', // Disable redirect-based methods
                    },
                }));
        const paymentIntent = yield stripe.paymentIntents.create(paymentIntentPayload, requestOptions);
        response = { success: true, data: paymentIntent };
        return response;
    }
    catch (error) {
        console.error(error.message, 'error.message');
        return { success: false, message: `Failed to list payments: ${(response.message) ? response.message : error.message}` };
    }
});
exports.createPaymentIntent = createPaymentIntent;
const retrievePaymentIntent = (paymentIntentId, company_uuid) => __awaiter(void 0, void 0, void 0, function* () {
    const stripe = yield getStripeClient(company_uuid);
    return stripe.paymentIntents.retrieve(paymentIntentId);
});
exports.retrievePaymentIntent = retrievePaymentIntent;
const updatePaymentIntentMetadata = (paymentIntentId, metadata, company_uuid) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const stripe = yield getStripeClient(company_uuid);
        const paymentIntent = yield stripe.paymentIntents.update(paymentIntentId, {
            metadata,
        });
        return { success: true, data: paymentIntent };
    }
    catch (error) {
        return {
            success: false,
            message: `Failed to update payment intent metadata: ${error.message}`,
        };
    }
});
exports.updatePaymentIntentMetadata = updatePaymentIntentMetadata;
const buildMetadataListPatch = (baseKey, values, maxChunkLength = 450) => {
    const normalizedValues = Array.from(new Set(values
        .map((value) => String(value !== null && value !== void 0 ? value : "").trim())
        .filter(Boolean)));
    if (!baseKey || normalizedValues.length === 0) {
        return {};
    }
    const chunks = [];
    let currentChunk = "";
    for (const value of normalizedValues) {
        const nextChunk = currentChunk ? `${currentChunk},${value}` : value;
        if (nextChunk.length > maxChunkLength && currentChunk) {
            chunks.push(currentChunk);
            currentChunk = value;
        }
        else {
            currentChunk = nextChunk;
        }
    }
    if (currentChunk) {
        chunks.push(currentChunk);
    }
    return chunks.reduce((accumulator, chunk, index) => {
        const key = index === 0 ? baseKey : `${baseKey}_${index + 1}`;
        accumulator[key] = chunk;
        return accumulator;
    }, {});
};
exports.buildMetadataListPatch = buildMetadataListPatch;
const parseMetadataList = (metadata, baseKey) => {
    if (!metadata || !baseKey) {
        return [];
    }
    const escapedBaseKey = baseKey.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const suffixRegex = new RegExp(`^${escapedBaseKey}_(\\d+)$`);
    const matchingKeys = Object.keys(metadata)
        .filter((key) => key === baseKey || suffixRegex.test(key))
        .sort((left, right) => {
        var _a, _b;
        const leftMatch = left.match(suffixRegex);
        const rightMatch = right.match(suffixRegex);
        const leftIndex = left === baseKey ? 0 : Number((_a = leftMatch === null || leftMatch === void 0 ? void 0 : leftMatch[1]) !== null && _a !== void 0 ? _a : Number.MAX_SAFE_INTEGER);
        const rightIndex = right === baseKey ? 0 : Number((_b = rightMatch === null || rightMatch === void 0 ? void 0 : rightMatch[1]) !== null && _b !== void 0 ? _b : Number.MAX_SAFE_INTEGER);
        return leftIndex - rightIndex;
    });
    return Array.from(new Set(matchingKeys
        .flatMap((key) => { var _a; return String((_a = metadata[key]) !== null && _a !== void 0 ? _a : "").split(","); })
        .map((value) => value.trim())
        .filter(Boolean)));
};
exports.parseMetadataList = parseMetadataList;
const refundPayment = (paymentIntentId, company_uuid, amount) => __awaiter(void 0, void 0, void 0, function* () {
    const stripe = yield getStripeClient(company_uuid);
    const refund = yield stripe.refunds.create({
        payment_intent: paymentIntentId,
        amount,
    });
    return refund;
});
exports.refundPayment = refundPayment;
const capturePaymentIntent = (paymentIntentId, company_uuid, amountToCapture) => __awaiter(void 0, void 0, void 0, function* () {
    const stripe = yield getStripeClient(company_uuid);
    return stripe.paymentIntents.capture(paymentIntentId, amountToCapture ? { amount_to_capture: amountToCapture } : undefined);
});
exports.capturePaymentIntent = capturePaymentIntent;
const cancelPaymentIntent = (paymentIntentId, company_uuid, cancellationReason) => __awaiter(void 0, void 0, void 0, function* () {
    const stripe = yield getStripeClient(company_uuid);
    return stripe.paymentIntents.cancel(paymentIntentId, cancellationReason ? { cancellation_reason: cancellationReason } : undefined);
});
exports.cancelPaymentIntent = cancelPaymentIntent;
const createSubscription = (customerId, priceId, company_uuid, trialPeriodDays) => __awaiter(void 0, void 0, void 0, function* () {
    const stripe = yield getStripeClient(company_uuid);
    const subscription = yield stripe.subscriptions.create({ customer: customerId, items: [{ price: priceId }], trial_period_days: trialPeriodDays, });
    return subscription;
});
exports.createSubscription = createSubscription;
const cancelSubscription = (subscriptionId, company_uuid) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const stripe = yield getStripeClient(company_uuid);
        const subscription = yield stripe.subscriptions.cancel(subscriptionId);
        return subscription;
    }
    catch (error) {
        throw new Error(`Failed to cancel subscription: ${error.message}`);
    }
});
exports.cancelSubscription = cancelSubscription;
const listPayments = (company_uuid_1, ...args_1) => __awaiter(void 0, [company_uuid_1, ...args_1], void 0, function* (company_uuid, limit = 10) {
    try {
        const stripe = yield getStripeClient(company_uuid);
        const payments = yield stripe.paymentIntents.list({ limit });
        return payments;
    }
    catch (error) {
        throw new Error(`Failed to list payments: ${error.message}`);
    }
});
exports.listPayments = listPayments;
const listSavedCards = (customerId, company_uuid) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const stripe = yield getStripeClient(company_uuid);
        const paymentMethods = yield stripe.paymentMethods.list({
            customer: customerId,
            type: 'card', // Only fetch card payment methods
        });
        return paymentMethods.data; // Return the list of saved cards
    }
    catch (error) {
        throw new Error(`Failed to list saved cards: ${error.message}`);
    }
});
exports.listSavedCards = listSavedCards;
const saveCard = (customerId_1, paymentMethodId_1, ...args_1) => __awaiter(void 0, [customerId_1, paymentMethodId_1, ...args_1], void 0, function* (customerId, paymentMethodId, is_default = false, company_uuid) {
    try {
        const resolvedCompanyUuid = String(company_uuid !== null && company_uuid !== void 0 ? company_uuid : "").trim();
        if (!resolvedCompanyUuid) {
            return {
                success: false,
                message: "company_uuid is required to save card.",
            };
        }
        const stripe = yield getStripeClient(resolvedCompanyUuid);
        // Attach the payment method to the customer
        const paymentMethod = yield stripe.paymentMethods.attach(paymentMethodId, {
            customer: customerId,
        });
        // Check if the payment method was successfully attached
        if (!paymentMethod || !paymentMethod.id) {
            throw new Error("Failed to attach payment method");
        }
        // Set the payment method as the default if specified
        if (is_default) {
            try {
                yield stripe.customers.update(customerId, {
                    invoice_settings: {
                        default_payment_method: paymentMethodId,
                    },
                });
            }
            catch (err) {
                console.error('Error setting default payment method:', err.message);
                throw new Error(`Failed to set default payment method: ${err.message}`);
            }
        }
        return { success: true, data: paymentMethod };
    }
    catch (error) {
        console.error('Error in saveCard function:', error.message);
        return { success: false, message: `Failed to save card: ${error.message}` };
    }
});
exports.saveCard = saveCard;
