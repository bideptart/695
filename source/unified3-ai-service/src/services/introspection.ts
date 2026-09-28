import { createHash } from 'node:crypto';
import { env } from '../config/env.js';

export interface IntrospectedIdentity {
  externalOrgId: string;
  orgName: string | null;
  userId: string | null;
}

interface CacheEntry {
  identity: IntrospectedIdentity;
  expiresAt: number;
}

const CACHE_TTL_MS = 45_000;
const cache = new Map<string, CacheEntry>();

function tokenCacheKey(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

// Confirmed against a real authenticated GET /api/user/info response
// (2026-08-24). Envelope: {data: {message, result: {...}}} — the "org id"
// unified3's own axios interceptor sends as X-ORG-ID lives at
// result.company_info.uuid (a distinct id from result.uuid, which is the
// *user's* id, and from result.user_info.site_uuid, which is a physical
// "site"/location under the company, not the company itself). The
// human-readable name lives at result.user_info.site_detail.name — there is
// no name field directly on company_info.
function extractIdentity(body: unknown): IntrospectedIdentity | null {
  if (!body || typeof body !== 'object') return null;
  const root = body as Record<string, unknown>;
  const wrapped = root.data && typeof root.data === 'object' ? (root.data as Record<string, unknown>) : root;
  const result = (wrapped.result && typeof wrapped.result === 'object' ? wrapped.result : wrapped) as Record<string, unknown>;

  const companyInfo = result.company_info && typeof result.company_info === 'object'
    ? (result.company_info as Record<string, unknown>)
    : undefined;
  const userInfo = result.user_info && typeof result.user_info === 'object'
    ? (result.user_info as Record<string, unknown>)
    : undefined;
  const siteDetail = userInfo?.site_detail && typeof userInfo.site_detail === 'object'
    ? (userInfo.site_detail as Record<string, unknown>)
    : undefined;

  // company_info.uuid is primary; user_info.site_uuid as a fallback in case
  // a future response omits company_info for some account type.
  const orgId = firstString(companyInfo?.uuid, userInfo?.site_uuid);
  if (!orgId) return null;

  const orgName = firstString(siteDetail?.name) ?? null;
  const userId = firstString(result.uuid) ?? null;

  return { externalOrgId: orgId, orgName, userId };
}

function firstString(...values: unknown[]): string | undefined {
  for (const value of values) {
    if (typeof value === 'string' && value.length > 0) return value;
  }
  return undefined;
}

/**
 * Validates a bearer token by forwarding it to unified3's own "who am I"
 * endpoint. Fails closed: any non-2xx response, network error, or
 * unparseable body results in `null` (unauthenticated) — never a guess.
 */
export async function introspectToken(bearerToken: string): Promise<IntrospectedIdentity | null> {
  const cacheKey = tokenCacheKey(bearerToken);
  const cached = cache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.identity;
  }

  let response: Response;
  try {
    response = await fetch(`${env.MAIN_API_BASE_URL}/api/user/info`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${bearerToken}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(8_000),
    });
  } catch {
    return null;
  }

  if (!response.ok) return null;

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return null;
  }

  const identity = extractIdentity(body);
  if (!identity) return null;

  cache.set(cacheKey, { identity, expiresAt: Date.now() + CACHE_TTL_MS });
  return identity;
}
