import { config as loadDotenv } from 'dotenv';

loadDotenv();

export class BootRefusal extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BootRefusal';
  }
}

function req(name: string): string {
  const v = process.env[name];
  if (v === undefined || v.trim() === '') {
    throw new BootRefusal(`${name} is not set. platform-api refuses to start.`);
  }
  return v.trim();
}

function opt(name: string, fallback: string): string {
  const v = process.env[name];
  return v === undefined || v.trim() === '' ? fallback : v.trim();
}

function num(name: string, fallback: number): number {
  const v = process.env[name];
  if (v === undefined || v.trim() === '') return fallback;
  const n = Number(v);
  if (!Number.isFinite(n)) throw new BootRefusal(`${name} must be a number, got "${v}".`);
  return n;
}

export interface AppConfig {
  nodeEnv: string;
  port: number;
  db: {
    host: string;
    port: number;
    user: string;
    password: string;
    controlDatabase: string;
    mainDatabase: string;
    connectionLimit: number;
  };
  adminJwtSecret: string;
  customerJwtSecret: string | null;
  sessionTtlHours: number;
  reauthWindowMinutes: number;
  mfaEncryptionKey: Buffer;
  impersonation: {
    /** Tickets are signed with ADMIN_JWT_SECRET; the audience keeps them apart. */
    ticketTtlSeconds: number;
    maxSessionMinutes: number;
  };
  captcha: {
    provider: 'turnstile' | 'test' | 'disabled';
    secret: string | null;
  };
  login: {
    maxFailures: number;
    windowMinutes: number;
    lockoutMinutes: number;
  };
  approvalTtlMinutes: number;
  alertWebhookUrl: string | null;
}

/** Contract 3.1: refuse to start on a missing or shared admin signing key. */
export function assertTokenSeparation(adminSecret: string, customerSecret: string | null): void {
  if (adminSecret.length < 32) {
    throw new BootRefusal('ADMIN_JWT_SECRET must be at least 32 characters.');
  }
  if (customerSecret !== null && adminSecret === customerSecret) {
    throw new BootRefusal(
      'ADMIN_JWT_SECRET is equal to JWT_SECRET. Platform tokens must not share the customer key. platform-api refuses to start.',
    );
  }
}

function readEncryptionKey(name: string): Buffer {
  const raw = req(name);
  let key: Buffer;
  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    key = Buffer.from(raw, 'hex');
  } else {
    key = Buffer.from(raw, 'base64');
  }
  if (key.length !== 32) {
    throw new BootRefusal(`${name} must decode to 32 bytes (64 hex characters or base64).`);
  }
  return key;
}

export function loadConfig(): AppConfig {
  const adminJwtSecret = req('ADMIN_JWT_SECRET');
  const rawCustomer = process.env['JWT_SECRET'];
  const customerJwtSecret =
    rawCustomer === undefined || rawCustomer.trim() === '' ? null : rawCustomer.trim();

  assertTokenSeparation(adminJwtSecret, customerJwtSecret);

  const provider = opt('CAPTCHA_PROVIDER', 'turnstile');
  if (provider !== 'turnstile' && provider !== 'test' && provider !== 'disabled') {
    throw new BootRefusal(`CAPTCHA_PROVIDER must be turnstile, test or disabled, got "${provider}".`);
  }
  if (provider === 'turnstile' && !process.env['TURNSTILE_SECRET']) {
    throw new BootRefusal('CAPTCHA_PROVIDER=turnstile needs TURNSTILE_SECRET.');
  }

  const maxSessionMinutes = num('IMPERSONATION_MAX_MINUTES', 30);
  if (maxSessionMinutes > 30) {
    throw new BootRefusal('IMPERSONATION_MAX_MINUTES may not exceed 30 (contract 3.x, pack H2).');
  }

  return {
    nodeEnv: opt('NODE_ENV', 'development'),
    port: num('PORT', 8090),
    db: {
      host: opt('DB_HOST', '127.0.0.1'),
      port: num('DB_PORT', 3306),
      user: req('DB_USER'),
      password: opt('DB_PASSWORD', ''),
      controlDatabase: opt('DB_CONTROL_NAME', 'mcm_control'),
      mainDatabase: opt('DB_MAIN_NAME', 'mycountrymobile_db'),
      connectionLimit: num('DB_POOL_SIZE', 10),
    },
    adminJwtSecret,
    customerJwtSecret,
    sessionTtlHours: num('SESSION_TTL_HOURS', 8),
    reauthWindowMinutes: num('REAUTH_WINDOW_MINUTES', 10),
    mfaEncryptionKey: readEncryptionKey('MFA_ENC_KEY'),
    impersonation: {
      ticketTtlSeconds: Math.min(num('IMPERSONATION_TICKET_TTL_SECONDS', 60), 60),
      maxSessionMinutes,
    },
    captcha: {
      provider,
      secret: process.env['TURNSTILE_SECRET']?.trim() ?? null,
    },
    login: {
      maxFailures: num('LOGIN_MAX_FAILURES', 5),
      windowMinutes: num('LOGIN_FAILURE_WINDOW_MINUTES', 15),
      lockoutMinutes: num('LOGIN_LOCKOUT_MINUTES', 15),
    },
    approvalTtlMinutes: num('APPROVAL_TTL_MINUTES', 60),
    alertWebhookUrl: process.env['ALERT_WEBHOOK_URL']?.trim() || null,
  };
}

let cached: AppConfig | null = null;

export function config(): AppConfig {
  if (cached === null) cached = loadConfig();
  return cached;
}

export function resetConfigForTests(): void {
  cached = null;
}
