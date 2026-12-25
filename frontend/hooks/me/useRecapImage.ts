'use client';

import { useQuery } from '@tanstack/react-query';
import { queryKeys } from '@/lib/queryKeys';

/**
 * The share image, fetched before anyone asks to share it. Safari only opens
 * the share sheet straight from a tap, and a tap that first waits for a
 * download no longer counts as one.
 */
export function useRecapImage(songsPlayed: number) {
  return useQuery({
    queryKey: queryKeys.me.recapImage(songsPlayed),
    queryFn: async () => {
      const response = await fetch('/recap/image');
      if (!response.ok) throw new Error('Could not make the recap image');
      return response.blob();
    },
    // The key changes with the numbers, so one picture is good until they do.
    staleTime: Infinity,
  });
}
