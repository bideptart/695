// THE REAL PAYMENT ADAPTER. WRITTEN, NEVER RUN.
//
// Nothing in this repository constructs it, no test exercises it, and
// selectProviderFromEnv() refuses to return it. It is here so the shape of the
// real thing is visible and reviewable before anybody wires it up, not so it
// can be switched on quietly.
//
// Two facts it has to respect, both measured on 21 September 2026:
//
// 1. The secret key is held PER ORGANISATION, in website_settings, encrypted.
//    There is no global key. So this adapter takes the key as a constructor
//    argument and the caller is responsible for fetching and decrypting the
//    right one for the organisation the invoice belongs to.
// 2. The live webhook that records the result stays in default-api. This
//    adapter does not listen for anything. platform-api learns the outcome by
//    reconciling payment_webhooks and billings read-only, in payments/reconcile.
//
// Before this is ever enabled: it needs a live test against the provider's test
// mode, an agreed retry and timeout policy, and the owner's approval. None of
// those exist.

import type {
  ChargeInput,
  FailureCategory,
  PaymentProvider,
  ProviderResult,
  RefundInput,
} from './provider';

const API = 'https://api.stripe.com/v1';

interface ProviderErrorBody {
  error?: { code?: string; decline_code?: string; message?: string; type?: string };
  id?: string;
  status?: string;
}

export class StripePaymentProvider implements PaymentProvider {
  readonly name = 'stripe';

  constructor(
    private readonly secretKey: string,
    private readonly customerRefFor: (companyUuid: string) => Promise<string>,
  ) {
    if (secretKey.trim().length === 0) {
      throw new Error('This adapter needs the organisation secret key from website_settings.');
    }
  }

  async charge(input: ChargeInput): Promise<ProviderResult> {
    const customer = await this.customerRefFor(input.companyUuid);
    return this.post('/payment_intents', input.idempotencyKey, {
      amount: String(minorUnits(input.amountMicros)),
      currency: input.currency.toLowerCase(),
      customer,
      confirm: 'true',
      off_session: 'true',
      description: input.description,
    });
  }

  async refund(input: RefundInput): Promise<ProviderResult> {
    if (input.providerRef === null) {
      return {
        ok: false,
        providerRef: null,
        failureCode: 'no_original_payment',
        failureCategory: 'configuration',
        detail: { reason: 'A refund needs the reference of the payment it reverses.' },
      };
    }
    return this.post('/refunds', input.idempotencyKey, {
      payment_intent: input.providerRef,
      amount: String(minorUnits(input.amountMicros)),
      reason: 'requested_by_customer',
    });
  }

  private async post(
    path: string,
    idempotencyKey: string,
    form: Record<string, string>,
  ): Promise<ProviderResult> {
    const response = await fetch(`${API}${path}`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${this.secretKey}`,
        'content-type': 'application/x-www-form-urlencoded',
        'idempotency-key': idempotencyKey,
      },
      body: new URLSearchParams(form).toString(),
    });

    const body = (await response.json()) as ProviderErrorBody;
    if (!response.ok || body.error !== undefined) {
      const code = body.error?.decline_code ?? body.error?.code ?? 'provider_error';
      return {
        ok: false,
        providerRef: body.id ?? null,
        failureCode: code,
        failureCategory: categorise(code, body.error?.type),
        detail: { http_status: response.status, message: body.error?.message ?? null },
      };
    }

    return {
      ok: body.status === 'succeeded',
      providerRef: body.id ?? null,
      failureCode: body.status === 'succeeded' ? null : (body.status ?? 'unknown'),
      failureCategory: body.status === 'succeeded' ? null : 'processing_error',
      detail: { http_status: response.status, status: body.status ?? null },
    };
  }
}

/** Micros to the provider's minor units. 1,000,000 micros is 100 cents. */
export function minorUnits(amountMicros: number): number {
  return Math.round(amountMicros / 10_000);
}

export function categorise(code: string, type?: string): FailureCategory {
  if (code === 'insufficient_funds') return 'insufficient_funds';
  if (code === 'expired_card') return 'expired_card';
  if (code === 'authentication_required') return 'authentication_required';
  if (code.includes('declin')) return 'card_declined';
  if (type === 'card_error') return 'card_declined';
  if (type === 'api_error' || type === 'idempotency_error') return 'processing_error';
  if (type === 'authentication_error' || type === 'invalid_request_error') return 'configuration';
  return 'unknown';
}
