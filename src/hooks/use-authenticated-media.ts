import { useQuery } from '@tanstack/react-query';
import { SESSION_NAME } from '@/lib/utils';

const isProtectedMediaUrl = (url: string) => /\/api\/media(?:\/|\?|$)/.test(url);

export const getMediaAuthorizationHeaders = (url: string): HeadersInit | undefined => {
  if (!isProtectedMediaUrl(url) || typeof window === 'undefined') return undefined;

  const accessToken = localStorage.getItem(SESSION_NAME);
  return accessToken ? { Authorization: `Bearer ${accessToken}` } : undefined;
};

export const fetchAuthenticatedMedia = (url: string, init: RequestInit = {}) => {
  const headers = new Headers(init.headers);
  const authorizationHeaders = getMediaAuthorizationHeaders(url);

  if (authorizationHeaders) {
    new Headers(authorizationHeaders).forEach((value, key) => {
      if (!headers.has(key)) headers.set(key, value);
    });
  }

  return fetch(url, { ...init, headers });
};

export const fetchAuthenticatedMediaObjectUrl = async (url: string, signal?: AbortSignal) => {
  if (!url) throw new Error('Missing media URL');

  const response = await fetchAuthenticatedMedia(url, { signal });
  if (!response.ok) {
    const error = new Error(`Failed to fetch media: ${response.status}`) as Error & {
      status?: number;
    };
    error.status = response.status;
    throw error;
  }

  const blob = await response.blob();
  if (!blob.size) throw new Error('Failed to fetch media: empty response');

  return URL.createObjectURL(blob);
};

type AuthenticatedMediaRetryOptions = {
  retryDelayMs?: number;
  retryOnAnyError?: boolean;
  retries?: number;
};

export const useAuthenticatedMediaUrl = (
  url: string,
  enabled = true,
  { retries = 1, retryDelayMs, retryOnAnyError = false }: AuthenticatedMediaRetryOptions = {},
) => {
  const requiresAuthentication = isProtectedMediaUrl(url);
  const query = useQuery({
    queryKey: ['authenticated-media', url],
    queryFn: ({ signal }) => fetchAuthenticatedMediaObjectUrl(url, signal),
    enabled: Boolean(enabled && url && requiresAuthentication),
    staleTime: Infinity,
    gcTime: 30 * 60 * 1000,
    /* A failed request must be tried again when the player is reopened. Call
       recordings are written asynchronously, so the URL can legitimately be
       present in the call log before the object exists in storage. */
    refetchOnMount: true,
    retry: (failureCount, error) => {
      if (failureCount >= retries) return false;
      if (retryOnAnyError) return true;

      const status = Number((error as Error & { status?: number })?.status || 0);
      return !status || status === 404 || status === 408 || status === 425 || status === 429 || status >= 500;
    },
    retryDelay: retryDelayMs,
  });

  return {
    ...query,
    data: requiresAuthentication ? query.data || '' : url,
    isLoading: requiresAuthentication ? query.isFetching : false,
  };
};
