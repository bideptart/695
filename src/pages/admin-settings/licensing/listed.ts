/* Whether the Licensing section is offered in the admin menu: always, to
   administrators. Kept in its own small file so the sidebar does not pull the
   whole screen into its bundle.

   Whether the SERVER side is installed is a separate question, answered by
   `licensingServerAnswers`: the screen asks it when a load fails, so it can say
   "not switched on on this server yet" instead of a generic error. A 404 (route
   not installed), a 401, a 5xx or a network error mean "not yet"; any other
   answer - the snapshot, or a 4xx such as "start a subscription first" - means
   the endpoint is there. */

import { apiClient, type CustomAxiosRequestConfig } from '@/services/api/axios';

export const LICENSING_LISTED = true;

export const licensingServerAnswers = async (): Promise<boolean> => {
  try {
    await apiClient({ method: 'GET', url: '/api/licensing/snapshot', hideToastOnError: true } as CustomAxiosRequestConfig);
    return true;
  } catch (e) {
    const status = (e as { response?: { status?: number } }).response?.status ?? 0;
    return status >= 400 && status < 500 && status !== 404 && status !== 401;
  }
};
