/* What the Profile page tells a person when their photo does not get through.
 * No imports, so the unit test loads it straight from source.
 *
 * A photo upload is two requests: the API is asked for a signed storage URL
 * (POST /api/media/upload/url), then the file is PUT straight to storage.
 * Either can fail, and until now both failed quietly - the cropper stayed
 * open with a spinner that never stopped, and the only words the person saw
 * were whatever the request layer happened to toast. These helpers give each
 * failure one plain sentence.
 */

export const PROFILE_UPLOAD_FALLBACK = 'Could not upload the photo. Try again.';

/* The company's recording quota used to refuse avatars too (the API compared
   the company's whole media footprint with the plan before signing ANY
   upload). The API side is exempting profile photos from that check; until
   that is installed the raw "Storage limit exceeded" needs saying in words a
   person can act on. */
export const STORAGE_FULL_MESSAGE =
  "Your company's media storage is full, so the photo could not be uploaded. Ask an administrator to free space or add storage.";

/* The two shapes the API uses for an error body: BaseController.sendError puts
   the text at `message`, ResponseModel at `error.message`. */
const serverMessage = (error: unknown): string => {
  const data = (error as any)?.response?.data;
  const text = data?.message || data?.error?.message;
  return String(text ?? '').trim();
};

/* The sentence for a failed signed-URL request: the server's own words when
   it gave any, a plainer one for the storage quota, the fallback otherwise. */
export const uploadFailureMessage = (error: unknown): string => {
  const text = serverMessage(error);
  if (!text) return PROFILE_UPLOAD_FALLBACK;
  if (/storage limit/i.test(text)) return STORAGE_FULL_MESSAGE;
  return text;
};

/* The sentence for a presigned PUT that answered outside 2xx. Storage answers
   with XML, not a message a person could read, so the status is all there is
   to show. */
export const storeFailureMessage = (status: number): string =>
  `The photo could not be stored (HTTP ${status}). Try again.`;

/* Said once the file is in storage. The photo only reaches the person's record
   when the form is saved, and the page never used to say so. */
export const PHOTO_READY_MESSAGE = 'Photo uploaded. Click Save profile to keep it.';
