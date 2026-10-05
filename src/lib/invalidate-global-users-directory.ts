import type { QueryClient } from '@tanstack/react-query';
import { USER_QUERY_KEYS } from '@/constants/user-query-keys';

export const invalidateGlobalUsersDirectory = (queryClient: QueryClient) => {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: USER_QUERY_KEYS.directoryAll }),
    // The People screen and Directory › People read their roster from here and no longer poll every 2 s.
    queryClient.invalidateQueries({ queryKey: ['directoryPeople'] }),
  ]);
};

