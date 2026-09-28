import { config } from '../config/env';

export interface CaptchaResult {
  ok: boolean;
  reason: string;
}

export interface CaptchaVerifier {
  readonly name: string;
  verify(token: string | null, ip: string): Promise<CaptchaResult>;
}

/** The real verifier. Never reached in tests; the double below is. */
export class TurnstileVerifier implements CaptchaVerifier {
  readonly name = 'turnstile';
  private readonly secret: string;
  private readonly endpoint: string;

  constructor(secret: string, endpoint = 'https://challenges.cloudflare.com/turnstile/v0/siteverify') {
    this.secret = secret;
    this.endpoint = endpoint;
  }

  async verify(token: string | null, ip: string): Promise<CaptchaResult> {
    if (!token) return { ok: false, reason: 'CAPTCHA_MISSING' };
    const body = new URLSearchParams({ secret: this.secret, response: token, remoteip: ip });
    const res = await fetch(this.endpoint, { method: 'POST', body });
    if (!res.ok) return { ok: false, reason: `CAPTCHA_PROVIDER_HTTP_${res.status}` };
    const parsed = (await res.json()) as { success?: boolean; 'error-codes'?: string[] };
    if (parsed.success === true) return { ok: true, reason: 'CAPTCHA_OK' };
    return { ok: false, reason: (parsed['error-codes'] ?? ['CAPTCHA_REJECTED']).join(',') };
  }
}

/** Test double. Accepts a fixed token so login can be exercised without Cloudflare. */
export class StubCaptchaVerifier implements CaptchaVerifier {
  readonly name = 'test';
  private readonly accepted: string;

  constructor(accepted = 'test-captcha-ok') {
    this.accepted = accepted;
  }

  verify(token: string | null): Promise<CaptchaResult> {
    if (token === this.accepted) return Promise.resolve({ ok: true, reason: 'CAPTCHA_OK' });
    return Promise.resolve({ ok: false, reason: 'CAPTCHA_REJECTED' });
  }
}

class DisabledCaptchaVerifier implements CaptchaVerifier {
  readonly name = 'disabled';
  verify(): Promise<CaptchaResult> {
    return Promise.resolve({ ok: true, reason: 'CAPTCHA_DISABLED' });
  }
}

let override: CaptchaVerifier | null = null;

export function setCaptchaVerifier(verifier: CaptchaVerifier | null): void {
  override = verifier;
}

export function captchaVerifier(): CaptchaVerifier {
  if (override !== null) return override;
  const c = config().captcha;
  if (c.provider === 'turnstile') return new TurnstileVerifier(c.secret as string);
  if (c.provider === 'test') return new StubCaptchaVerifier();
  return new DisabledCaptchaVerifier();
}
