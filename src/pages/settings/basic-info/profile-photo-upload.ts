/* The signed storage URL for a person's own profile photo.
 *
 *   POST /api/media/upload/url  { uuid: <company>, type: 'profile', file_name }
 *   -> { url, file_name }  (the storage figures the API adds are not needed here)
 *
 * Same endpoint the shared `mediaUploadUrl` in services/api calls, asked here
 * with the request layer's toast switched off: the Profile page shows one
 * sentence of its own for a failure (see profile-photo-messages.ts) instead of
 * the raw server text followed by a second message. A response without a URL
 * is a failure too - the old code treated it as nothing happening. */

import { apiClient, type CustomAxiosRequestConfig } from '@/services/api/axios';
import { PROFILE_UPLOAD_FALLBACK } from './profile-photo-messages';

const UPLOAD_URL = '/api/media/upload/url';

export interface ProfilePhotoTarget {
  url: string;
  file_name: string;
}

export const requestProfilePhotoUploadUrl = async ({
  companyUuid,
  fileName,
}: {
  companyUuid?: string;
  fileName: string;
}): Promise<ProfilePhotoTarget> => {
  const response = await apiClient({
    method: 'POST',
    url: UPLOAD_URL,
    data: { uuid: companyUuid, type: 'profile', file_name: fileName },
    hideToastOnError: true,
  } as CustomAxiosRequestConfig);
  const result = response?.data?.data?.result;
  if (!result?.url || !result?.file_name) {
    throw new Error(PROFILE_UPLOAD_FALLBACK);
  }
  return { url: String(result.url), file_name: String(result.file_name) };
};
