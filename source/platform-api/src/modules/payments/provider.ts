// The payment provider sits behind this interface, and behind it in this lane
// there is ONLY the deterministic fake. No call is made to any real payment
// provider from this code, in tests or otherwise. The real adapter exists in
// provider-stripe.ts, is never selected unless somebody deliberately configures
// it, and has never been run.

export type FailureCategory =
  | 'card_declined'
  | 'insufficient_funds'
  | 'expired_card'
  | 'authentication_required'
  | 'processing_error'
  | 'configuration'
  | 'unknown';

export interface ChargeInput {
  idempotencyKey: string;
  companyUuid: string;
  amountMicros: number;
  currency: string;
  description: string;
}

export interface RefundInput {
  idempotencyKey: string;
  companyUuid: string;
  providerRef: string | null;
  amountMicros: number;
  currency: string;
  reason: string;
}

export interface ProviderResult {
  ok: boolean;
  providerRef: string | null;
  failureCode: string | null;
  failureCategory: FailureCategory | null;
  detail: Record<string, unknown>;
}

export interface PaymentProvider {
  readonly name: string;
  charge(input: ChargeInput): Promise<ProviderResult>;
  refund(input: RefundInput): Promise<ProviderResult>;
}

/**
 * Deterministic by construction: the outcome is a pure function of the
 * idempotency key, so the same key always gives the same answer and a test
 * never depends on luck. Keys containing "decline", "nofunds", "expired" or
 * "authreq" fail in that named way; everything else succeeds.
 */
export class FakePaymentProvider implements PaymentProvider {
  readonly name = 'fake';

  private readonly seen = new Map<string, ProviderResult>();

  async charge(input: ChargeInput): Promise<ProviderResult> {
    return this.resolve(input.idempotencyKey, 'ch');
  }

  async refund(input: RefundInput): Promise<ProviderResult> {
    return this.resolve(input.idempotencyKey, 're');
  }

  /** What the provider itself remembers, so a replay is answered, not repeated. */
  private resolve(key: string, prefix: string): ProviderResult {
    const remembered = this.seen.get(key);
    if (remembered !== undefined) return remembered;

    const lowered = key.toLowerCase();
    const scripted: [string, string, FailureCategory][] = [
      ['decline', 'card_declined', 'card_declined'],
      ['nofunds', 'insufficient_funds', 'insufficient_funds'],
      ['expired', 'expired_card', 'expired_card'],
      ['authreq', 'authentication_required', 'authentication_required'],
    ];
    const hit = scripted.find(([needle]) => lowered.includes(needle));

    const result: ProviderResult =
      hit === undefined
        ? {
            ok: true,
            providerRef: `${prefix}_fake_${fingerprint(key)}`,
            failureCode: null,
            failureCategory: null,
            detail: { provider: 'fake', deterministic: true },
          }
        : {
            ok: false,
            providerRef: null,
            failureCode: hit[1],
            failureCategory: hit[2],
            detail: { provider: 'fake', deterministic: true, scripted_by: hit[0] },
          };

    this.seen.set(key, result);
    return result;
  }

  /** Test seam. Production never calls it; there is no production path at all. */
  forget(): void {
    this.seen.clear();
  }
}

let provider: PaymentProvider = new FakePaymentProvider();

export function paymentProvider(): PaymentProvider {
  return provider;
}

/**
 * Selects the provider. PAYMENT_PROVIDER is 'fake' unless somebody sets it, and
 * nothing in this repository sets it. Choosing 'stripe' is a deliberate act by
 * a person who has also read HANDOVER-PA7.md.
 */
export function selectProviderFromEnv(): PaymentProvider {
  const wanted = (process.env['PAYMENT_PROVIDER'] ?? 'fake').trim().toLowerCase();
  if (wanted === 'fake') {
    provider = new FakePaymentProvider();
    return provider;
  }
  throw new Error(
    `PAYMENT_PROVIDER="${wanted}" is not enabled in this build. Lane PA-7 ships the fake only. ` +
      'See HANDOVER-PA7.md before enabling a real provider.',
  );
}

export function setProviderForTests(next: PaymentProvider): void {
  provider = next;
}

function fingerprint(value: string): string {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}
