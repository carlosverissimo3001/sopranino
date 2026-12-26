'use client';

import { useEffect, useRef, useState } from 'react';
import { api } from '@/sdk/client';
import type { GauntletRound } from './useSpeedRun';

const TICK_MS = 100;

interface UseRoundClockOptions {
  runId: string | null;
  round: GauntletRound | null;
  /** Whether there is no more waiting for the round's audio. */
  isAudioSettled: boolean;
}

export interface RoundClock {
  secondsLeft: number;
  totalSeconds: number;
  isRunning: boolean;
  isOver: boolean;
}

/**
 * The time left on a round, as the server counts it. The clock starts when the
 * audio has loaded, or when the server stops waiting for it. Null for an API
 * that has no clock.
 */
export function useRoundClock({
  runId,
  round,
  isAudioSettled,
}: UseRoundClockOptions): RoundClock | null {
  const [clock, setClock] = useState<{ token: string; secondsLeft: number }>();
  const endsAtRef = useRef<{ token: string; at: number } | null>(null);

  useEffect(() => {
    if (!round || !runId) return;
    const { token, msLeft, loadMsLeft, readAt } = round;

    const waitEndsAt = readAt + loadMsLeft;
    if (
      isAudioSettled &&
      endsAtRef.current?.token !== token &&
      Date.now() < waitEndsAt
    ) {
      endsAtRef.current = { token, at: Date.now() + msLeft };
      // Unheard, the server starts the clock itself, a few seconds later.
      void api
        .gauntletControllerStartClock({ id: runId, token })
        .catch(() => {});
    }

    const tick = () => {
      const now = Date.now();
      if (endsAtRef.current?.token !== token) {
        if (now < waitEndsAt) return;
        endsAtRef.current = { token, at: waitEndsAt + msLeft };
      }
      const secondsLeft = Math.max(
        Math.ceil((endsAtRef.current.at - now) / 1000),
        0,
      );
      // The same object while the second lasts, so the page renders once in it.
      setClock((prev) =>
        prev?.token === token && prev.secondsLeft === secondsLeft
          ? prev
          : { token, secondsLeft },
      );
    };
    tick();
    const timer = setInterval(tick, TICK_MS);
    return () => clearInterval(timer);
  }, [runId, round, isAudioSettled]);

  if (!round) return null;
  const isRunning = clock?.token === round.token;
  const secondsLeft = isRunning
    ? clock.secondsLeft
    : Math.ceil(round.msLeft / 1000);
  return {
    secondsLeft,
    totalSeconds: round.totalMs / 1000,
    isRunning,
    isOver: isRunning && secondsLeft === 0,
  };
}
