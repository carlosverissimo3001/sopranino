'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { getApiErrorMessage } from '@/lib/api-error';
import { api } from '@/sdk/client';

/**
 * Disconnects Spotify. Everything is refetched afterwards, not only /me: the
 * playlist lists and anything else read through the Spotify link are stale.
 */
export function useUnlinkSpotify() {
  const queryClient = useQueryClient();

  return useMutation<void, Error>({
    mutationFn: async () => {
      try {
        await api.authControllerUnlinkSpotify();
      } catch (e) {
        throw new Error(await getApiErrorMessage(e));
      }
    },
    onSuccess: () => queryClient.invalidateQueries(),
  });
}
