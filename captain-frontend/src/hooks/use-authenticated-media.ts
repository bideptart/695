import { useQuery } from '@tanstack/react-query';
import { SESSION_NAME } from '@/lib/utils';

/* Matches default-api's generic media proxy (/api/media/...) AND
   inbox-api's per-inbox avatar endpoint (/api/inboxes/:id/avatar) --
   both require the same bearer token this app already holds (see
   inbox-axios.tsx's own header comment: inbox-api trusts the identical
   SESSION_NAME token apiClient uses), just on two different backend
   hosts/paths. Everything else Api::InboxesController serves (the RCS
   Sender logo/banner) is deliberately a SEPARATE, unauthenticated
   public/signed-token route instead (see lib/rcs-sender-images.ts's
   header comment for why) and must NOT be matched here -- adding an
   Authorization header to a request Infobip itself has to be able to
   make with no session would be actively wrong, not just unnecessary. */
const isProtectedMediaUrl = (url: string) =>
  /\/api\/media(?:\/|\?|$)/.test(url) || /\/api\/inboxes\/[^/]+\/avatar(?:\?|$)/.test(url);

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
    throw new Error(`Failed to fetch media: ${response.status}`);
  }

  const blob = await response.blob();
  if (!blob.size) throw new Error('Failed to fetch media: empty response');

  return URL.createObjectURL(blob);
};

export const useAuthenticatedMediaUrl = (url: string, enabled = true) => {
  const requiresAuthentication = isProtectedMediaUrl(url);
  const query = useQuery({
    queryKey: ['authenticated-media', url],
    queryFn: ({ signal }) => fetchAuthenticatedMediaObjectUrl(url, signal),
    enabled: Boolean(enabled && url && requiresAuthentication),
    staleTime: Infinity,
    gcTime: 30 * 60 * 1000,
    refetchOnMount: false,
    retry: 1,
  });

  return {
    ...query,
    data: requiresAuthentication ? query.data || '' : url,
    isLoading: requiresAuthentication ? query.isLoading : false,
  };
};
