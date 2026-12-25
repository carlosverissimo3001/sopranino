'use client';

import { useQuery } from '@tanstack/react-query';
import { queryKeys } from '@/lib/queryKeys';
import { api } from '@/sdk/client';

/** The player's year, across every mode. */
export function useRecap(options?: { enabled?: boolean }) {
  return useQuery({
    queryKey: queryKeys.me.recap,
    queryFn: () => api.recapControllerGet(),
    // Someone a few songs short comes back here to see the count go down.
    staleTime: (query) => (query.state.data?.ready ? 60 * 1000 : 0),
    enabled: options?.enabled ?? true,
  });
}
