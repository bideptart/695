import Stripe from "stripe";
import CommonHelper from "@/helpers/CommonHelper";
const dotenv = require("dotenv");

dotenv.config();

const getStripeClient = async (company_uuid: string): Promise<Stripe> => {
    if (!company_uuid) {
        throw new Error("company_uuid is required.");
    }
    const stripeDetails = await CommonHelper.getStripeDetails(company_uuid);
    const stripeSecretKey = String(stripeDetails?.stripe_secret_key ?? "").trim();
    if (!stripeSecretKey) {
        throw new Error(`Stripe secret key not found for company_uuid: ${company_uuid}`);
    }
    return new Stripe(stripeSecretKey);
};

export const createCustomer = async (
    email: string,
    name: string,
    metadata: Record<string, string> = {},
    company_uuid: string,
): Promise<{ success: boolean, data?: Stripe.Customer, message?: string }> => {
    try {
        const stripe = await getStripeClient(company_uuid);
        const params: any = { email };
        if (name) params.name = name;
        if (metadata) params.metadata = metadata;

        const customer = await stripe.customers.create(params);

        return { success: true, data: customer };
    } catch (error: any) {
        return { success: false, message: `Failed to list payments: ${error.message}` }
    }
}

export const getCustomer = async (customerId: string, company_uuid: string): Promise<Stripe.Customer> => {
    const stripe = await getStripeClient(company_uuid);
    const customer = await stripe.customers.retrieve(customerId) as Stripe.Customer;
    return customer;
};

type CreatePaymentIntentOptions = {
    manualCapture?: boolean;
    paymentMethodTypes?: string[];
};

export const createPaymentIntent = async (
    amount: number,
    currency: string,
    customer: string,
    payment_method: string,
    metadata: any = {},
    company_uuid?: string,
    autoDebit: boolean = false,
    requestOptions?: Stripe.RequestOptions,
    intentOptions: CreatePaymentIntentOptions = {},
): Promise<{ success: boolean, data?: Stripe.PaymentIntent, message?: string }> => {
    let response: any = {};
    try {

        // Normalize amount (string | number → integer cents)
        const normalizedAmount = Math.round(
            typeof amount === 'string' ? parseFloat(amount) : amount
        );

        if (!Number.isInteger(normalizedAmount) || normalizedAmount <= 0) {
            return {
                success: false,
                message: "Invalid amount. Amount must be a positive integer in cents."
            };
        }

        const resolvedCompanyUuid = String(
            company_uuid ?? metadata?.company_uuid ?? metadata?.company_id ?? ""
        ).trim();
        if (!resolvedCompanyUuid) {
            return {
                success: false,
                message: "company_uuid is required to create payment intent."
            };
        }

        const stripe = await getStripeClient(resolvedCompanyUuid);
        const {
            manualCapture = false,
            paymentMethodTypes = ["card"],
        } = intentOptions;

        const paymentIntentPayload: Stripe.PaymentIntentCreateParams = autoDebit
            ? {
                amount: normalizedAmount,
                currency,
                customer,
                payment_method,
                confirm: true,
                off_session: true,
                metadata,
            }
            : {
                amount: normalizedAmount, // Amount should come from the request (req.body)
                currency, // Currency should come from the request
                customer, // Associate the paymentIntent with the customer
                payment_method, // Use the attached payment method
                confirm: true, // Automatically confirm the PaymentIntent
                setup_future_usage: 'off_session',
                use_stripe_sdk: true,
                metadata: metadata,
                ...(manualCapture
                    ? {
                        capture_method: "manual",
                        payment_method_types: paymentMethodTypes as any,
                    }
                    : {
                        automatic_payment_methods: {
                            enabled: true,
                            allow_redirects: 'never', // Disable redirect-based methods
                        },
                    }),
            };

        const paymentIntent = await stripe.paymentIntents.create(
            paymentIntentPayload,
            requestOptions,
        );
        response = { success: true, data: paymentIntent };
        return response;
    } catch (error: any) {
        console.error(error.message, 'error.message');
        return { success: false, message: `Failed to list payments: ${(response.message) ? response.message : error.message}` }
    }
};

export const retrievePaymentIntent = async (
    paymentIntentId: string,
    company_uuid: string,
): Promise<Stripe.PaymentIntent> => {
    const stripe = await getStripeClient(company_uuid);
    return stripe.paymentIntents.retrieve(paymentIntentId);
};

export const updatePaymentIntentMetadata = async (
    paymentIntentId: string,
    metadata: Record<string, string>,
    company_uuid: string,
): Promise<{ success: boolean, data?: Stripe.PaymentIntent, message?: string }> => {
    try {
        const stripe = await getStripeClient(company_uuid);
        const paymentIntent = await stripe.paymentIntents.update(paymentIntentId, {
            metadata,
        });

        return { success: true, data: paymentIntent };
    } catch (error: any) {
        return {
            success: false,
            message: `Failed to update payment intent metadata: ${error.message}`,
        };
    }
};

export const buildMetadataListPatch = (
    baseKey: string,
    values: string[],
    maxChunkLength: number = 450,
): Record<string, string> => {
    const normalizedValues = Array.from(
        new Set(
            values
                .map((value) => String(value ?? "").trim())
                .filter(Boolean),
        ),
    );

    if (!baseKey || normalizedValues.length === 0) {
        return {};
    }

    const chunks: string[] = [];
    let currentChunk = "";

    for (const value of normalizedValues) {
        const nextChunk = currentChunk ? `${currentChunk},${value}` : value;
        if (nextChunk.length > maxChunkLength && currentChunk) {
            chunks.push(currentChunk);
            currentChunk = value;
        } else {
            currentChunk = nextChunk;
        }
    }

    if (currentChunk) {
        chunks.push(currentChunk);
    }

    return chunks.reduce<Record<string, string>>((accumulator, chunk, index) => {
        const key = index === 0 ? baseKey : `${baseKey}_${index + 1}`;
        accumulator[key] = chunk;
        return accumulator;
    }, {});
};

export const parseMetadataList = (
    metadata: Record<string, any> | null | undefined,
    baseKey: string,
): string[] => {
    if (!metadata || !baseKey) {
        return [];
    }

    const escapedBaseKey = baseKey.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const suffixRegex = new RegExp(`^${escapedBaseKey}_(\\d+)$`);
    const matchingKeys = Object.keys(metadata)
        .filter((key) => key === baseKey || suffixRegex.test(key))
        .sort((left, right) => {
            const leftMatch = left.match(suffixRegex);
            const rightMatch = right.match(suffixRegex);
            const leftIndex = left === baseKey ? 0 : Number(leftMatch?.[1] ?? Number.MAX_SAFE_INTEGER);
            const rightIndex = right === baseKey ? 0 : Number(rightMatch?.[1] ?? Number.MAX_SAFE_INTEGER);
            return leftIndex - rightIndex;
        });

    return Array.from(
        new Set(
            matchingKeys
                .flatMap((key) => String(metadata[key] ?? "").split(","))
                .map((value) => value.trim())
                .filter(Boolean),
        ),
    );
};

export const refundPayment = async (paymentIntentId: string, company_uuid: string, amount?: number): Promise<Stripe.Refund> => {
    const stripe = await getStripeClient(company_uuid);
    const refund = await stripe.refunds.create({
        payment_intent: paymentIntentId,
        amount,
    });
    return refund;
};

export const capturePaymentIntent = async (
    paymentIntentId: string,
    company_uuid: string,
    amountToCapture?: number,
): Promise<Stripe.PaymentIntent> => {
    const stripe = await getStripeClient(company_uuid);
    return stripe.paymentIntents.capture(
        paymentIntentId,
        amountToCapture ? { amount_to_capture: amountToCapture } : undefined,
    );
};

export const cancelPaymentIntent = async (
    paymentIntentId: string,
    company_uuid: string,
    cancellationReason?: Stripe.PaymentIntentCancelParams.CancellationReason,
): Promise<Stripe.PaymentIntent> => {
    const stripe = await getStripeClient(company_uuid);
    return stripe.paymentIntents.cancel(
        paymentIntentId,
        cancellationReason ? { cancellation_reason: cancellationReason } : undefined,
    );
};

export const createSubscription = async (customerId: string, priceId: string, company_uuid: string, trialPeriodDays?: number): Promise<Stripe.Subscription> => {
    const stripe = await getStripeClient(company_uuid);
    const subscription = await stripe.subscriptions.create({ customer: customerId, items: [{ price: priceId }], trial_period_days: trialPeriodDays, });
    return subscription;
};

export const cancelSubscription = async (subscriptionId: string, company_uuid: string): Promise<Stripe.Subscription> => {
    try {
        const stripe = await getStripeClient(company_uuid);
        const subscription = await stripe.subscriptions.cancel(subscriptionId);
        return subscription;
    } catch (error: any) {
        throw new Error(`Failed to cancel subscription: ${error.message}`);
    }
};

export const listPayments = async (
    company_uuid: string,
    limit: number = 10,
): Promise<Stripe.ApiList<Stripe.PaymentIntent>> => {
    try {
        const stripe = await getStripeClient(company_uuid);
        const payments = await stripe.paymentIntents.list({ limit });
        return payments;
    } catch (error: any) {
        throw new Error(`Failed to list payments: ${error.message}`);
    }
};

export const listSavedCards = async (customerId: string, company_uuid: string): Promise<Stripe.PaymentMethod[]> => {
    try {
        const stripe = await getStripeClient(company_uuid);
        const paymentMethods = await stripe.paymentMethods.list({
            customer: customerId,
            type: 'card', // Only fetch card payment methods
        });
        return paymentMethods.data; // Return the list of saved cards
    } catch (error: any) {
        throw new Error(`Failed to list saved cards: ${error.message}`);
    }
};


export const saveCard = async (
    customerId: string,
    paymentMethodId: string,
    is_default: boolean = false,
    company_uuid?: string,
): Promise<{ success: boolean, data?: Stripe.PaymentMethod, message?: string }> => {
    try {
        const resolvedCompanyUuid = String(company_uuid ?? "").trim();
        if (!resolvedCompanyUuid) {
            return {
                success: false,
                message: "company_uuid is required to save card.",
            };
        }
        const stripe = await getStripeClient(resolvedCompanyUuid);

        // Attach the payment method to the customer
        const paymentMethod = await stripe.paymentMethods.attach(paymentMethodId, {
            customer: customerId,
        });

        // Check if the payment method was successfully attached
        if (!paymentMethod || !paymentMethod.id) {
            throw new Error("Failed to attach payment method");
        }

        // Set the payment method as the default if specified
        if (is_default) {
            try {
                await stripe.customers.update(customerId, {
                    invoice_settings: {
                        default_payment_method: paymentMethodId,
                    },
                });
            } catch (err: any) {
                console.error('Error setting default payment method:', err.message);
                throw new Error(`Failed to set default payment method: ${err.message}`);
            }
        }

        return { success: true, data: paymentMethod };
    } catch (error: any) {
        console.error('Error in saveCard function:', error.message);
        return { success: false, message: `Failed to save card: ${error.message}` };
    }
};
