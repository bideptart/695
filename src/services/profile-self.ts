/* Authoritative signed-in identity profile.
 *
 * Keep this client outside the Settings page: the same central record is read
 * by the global user context, meetings, PBX UI and every other product area.
 * A 404 is feature-detected for safe rollout to older API installations. */

import { isEndpointAbsent } from '@/lib/company-settings-api';
import { apiClient, type CustomAxiosRequestConfig } from '@/services/api/axios';

export const SELF_PROFILE_QUERY_KEY = ['profile', 'self'];

const SELF_URL = '/api/profile/self';
const UPDATE_SELF_URL = '/api/profile/update-self';

export interface SelfProfile {
  uuid?: string;
  first_name?: string;
  last_name?: string;
  job_title?: string | null;
  pronouns?: string | null;
  interface_language?: string | null;
  profile_version?: number;
}

export type SelfProfileStore = 'unknown' | 'present' | 'absent';

let store: SelfProfileStore = 'unknown';

export const getSelfProfileStore = (): SelfProfileStore => store;

export const resetSelfProfileDetection = (): void => {
  store = 'unknown';
};

const unwrap = (response: any): SelfProfile | null => {
  const result = response?.data?.data?.result ?? response?.data?.result ?? null;
  return result && typeof result === 'object' ? (result as SelfProfile) : null;
};

export const fetchSelfProfile = async (): Promise<SelfProfile | null> => {
  if (store === 'absent') return null;
  try {
    const response = await apiClient({
      method: 'POST',
      url: SELF_URL,
      data: {},
      hideToastOnError: true,
    } as CustomAxiosRequestConfig);
    store = 'present';
    return unwrap(response) || {};
  } catch (error: any) {
    if (store === 'unknown' && isEndpointAbsent(error)) {
      store = 'absent';
      return null;
    }
    throw error;
  }
};

export type UpdateSelfOutcome =
  { kind: 'saved'; profile: SelfProfile; message: string } | { kind: 'absent' };

export const updateSelfProfile = async (values: SelfProfile): Promise<UpdateSelfOutcome> => {
  if (store === 'unknown') {
    if ((await fetchSelfProfile()) === null) return { kind: 'absent' };
  }
  if (store === 'absent') return { kind: 'absent' };

  const response = await apiClient({ method: 'POST', url: UPDATE_SELF_URL, data: values });
  return {
    kind: 'saved',
    profile: unwrap(response) || {},
    message: response?.data?.data?.message || 'Profile saved.',
  };
};
