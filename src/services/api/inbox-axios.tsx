import { getEnv, SESSION_NAME } from '@/lib/utils';
import axios, { AxiosError } from 'axios';
import type { CustomAxiosRequestConfig } from './axios';
import { redactRequestError, redactRequestRecord } from '@/lib/request-error-redaction';
import { endSessionHere, tabIsCutOff } from '@/lib/session-end';

/**
 * Second axios client, for inbox-api (mcm-repos/inbox-api) — the Rails
 * Conversations/Messages/Teams/Labels/Inboxes service behind the Messenger
 * UI. Deliberately a separate client from `apiClient` (./axios.tsx) rather
 * than a shared instance with a per-call baseURL override: inbox-api is a
 * different backend service on its own host/port (VITE_INBOX_API_BASE_URL,
 * default http://localhost:3002 in local dev — see mcm-repos/inbox-api's
 * own docker-compose.yml), not another route under default-api.
 *
 * Auth is intentionally the *same* bearer token as `apiClient` — inbox-api
 * has no login/session of its own; its ApplicationController forwards
 * whatever token it's given straight to default-api's own
 * `/v2/verify-token` and trusts the result (see
 * mcm-repos/inbox-api/app/services/authentication_service.rb). So this
 * client reads the same SESSION_NAME localStorage key `apiClient` does,
 * rather than tracking a second token.
 *
 * Error handling is deliberately thinner than `apiClient`'s: no global
 * error toast (callers are React Query hooks that expose their own
 * isError/error state to the UI) and no request-level `limit` clamping
 * (inbox-api's own pagination is unrelated to default-api's MAX_PAGE_LIMIT
 * convention). The 401 → session-teardown behavior IS mirrored, since an
 * expired/invalid token is exactly as fatal here as it is against
 * default-api (inbox-api will 401 on the exact same token default-api
 * would have rejected, since it's the same verify-token call).
 *
 * One more global signal IS raised here despite that "thinner" rule: a
 * `maintenance`-shaped 503 (inbox-api has pending migrations and
 * PendingMigrationJsonMiddleware caught it -- see
 * mcm-repos/inbox-api/app/middleware/pending_migration_json_middleware.rb)
 * dispatches `inbox-api-maintenance` with detail:true, and any successful
 * response dispatches it with detail:false so the gate self-clears once
 * the backend recovers. This one's app-wide because there's no per-query
 * UI that can meaningfully render when literally every inbox-api call is
 * failing the same way -- see InboxApiMaintenanceGate in App.tsx.
 */
export const inboxApiClient = axios.create({
  baseURL: getEnv().VITE_INBOX_API_BASE_URL,
  headers: {
    Accept: 'application/json',
    'Content-Type': 'application/json; charset=utf-8',
  },
});

inboxApiClient.interceptors.request.use(
  (config) => {
    config.headers = config.headers ?? {};
    /* A tab seeing out a call after another tab signed in as somebody else
       sends nothing under their token (lib/session-end.ts: tabIsCutOff). */
    if (tabIsCutOff()) {
      return Promise.reject(
        Object.assign(new Error('Session ended; request not sent'), { sessionTerminated: true }),
      );
    }
    const accessToken = localStorage.getItem(SESSION_NAME) || '';
    if (accessToken) {
      config.headers['Authorization'] = `Bearer ${accessToken}`;
    }
    return config;
  },
  (error) => Promise.reject(error),
);

export const INBOX_API_MAINTENANCE_EVENT = 'inbox-api-maintenance';

const isMaintenanceResponse = (error: AxiosError) =>
  error?.response?.status === 503 &&
  (error.response.data as { error?: { code?: string } } | undefined)?.error?.code ===
    'maintenance';

inboxApiClient.interceptors.response.use(
  (response) => {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(INBOX_API_MAINTENANCE_EVENT, { detail: false }));
    }
    /* Without the request's token or body (lib/request-error-redaction.ts). */
    return redactRequestRecord(response);
  },
  (error: AxiosError) => {
    const config = error.config as CustomAxiosRequestConfig | undefined;
    if (error?.response?.status === 401 && !config?.allowUnauthorized) {
      /* As the main client does (lib/session-end.ts). */
      endSessionHere();
    }
    if (typeof window !== 'undefined' && isMaintenanceResponse(error)) {
      window.dispatchEvent(new CustomEvent(INBOX_API_MAINTENANCE_EVENT, { detail: true }));
    }
    /* Without the session token or the body that was sent
       (lib/request-error-redaction.ts). */
    return Promise.reject(redactRequestError(error));
  },
);

/** False when the build has no inbox-api address: requests would then go to the portal's own origin, so callers say so instead. */
export const inboxApiConfigured = (): boolean => Boolean(String(getEnv().VITE_INBOX_API_BASE_URL || '').trim());
