'use client';

import { useSyncExternalStore } from 'react';
import { hasFinishedRound, subscribeFinishedRound } from '@/lib/first-round';

/**
 * Hydrates with what the server read from the cookie, so neither kind of
 * visitor sees the other's landing first, then follows the round being played.
 */
export function useHasFinishedRound(onServer: boolean): boolean {
  return useSyncExternalStore(
    subscribeFinishedRound,
    hasFinishedRound,
    () => onServer,
  );
}
