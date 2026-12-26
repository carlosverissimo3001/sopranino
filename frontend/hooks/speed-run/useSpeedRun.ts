'use client';

import { useState, useCallback } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/sdk/client';
import { getApiErrorMessage } from '@/lib/api-error';
import { queryKeys } from '@/lib/queryKeys';
import type {
  GauntletRoundDto,
  StartRunDto,
  StartRunDtoDifficultyEnum,
} from '@/sdk';
import { SNIPPET_STEPS } from '@/lib/snippet-timeline';

export type GauntletPhase = 'IDLE' | 'PLAYING' | 'ENDED';

export interface RecentTrack {
  name: string;
  artistName: string;
  albumArt?: string;
  position: number;
}

/** A round's clock, and when it was read. Absent from an API without one. */
export interface GauntletRound extends GauntletRoundDto {
  readAt: number;
}

function readRound(round: GauntletRoundDto | undefined): GauntletRound | null {
  return round ? { ...round, readAt: Date.now() } : null;
}

interface GauntletRunState {
  phase: GauntletPhase;
  runId: string | null;
  score: number;
  difficulty: StartRunDtoDifficultyEnum | null;
  previewUrl: string | null;
  snippetDuration: number;
  round: GauntletRound | null;
  timedOut: boolean;
  isNewPersonalBest: boolean;
  isNewDailyBest: boolean;
  recentTracks: RecentTrack[];
  /** Every song guessed right, from the server once the run is over. */
  guessedTracks: RecentTrack[] | null;
  gameOverTrack: { name: string; artistName: string; albumArt?: string } | null;
}

const INITIAL_STATE: GauntletRunState = {
  phase: 'IDLE',
  runId: null,
  score: 0,
  difficulty: null,
  previewUrl: null,
  snippetDuration: SNIPPET_STEPS[3],
  round: null,
  timedOut: false,
  isNewPersonalBest: false,
  isNewDailyBest: false,
  recentTracks: [],
  guessedTracks: null,
  gameOverTrack: null,
};

type GuessParams = {
  trackId?: string;
  skip?: boolean;
  trackName?: string;
  artistName?: string;
  albumName?: string;
  isrc?: string;
};

/** What ends a round nobody answered. */
const TIME_RAN_OUT: GuessParams = { skip: true };

export function useGauntletRun() {
  const [state, setState] = useState<GauntletRunState>(INITIAL_STATE);
  const queryClient = useQueryClient();

  const startMutation = useMutation({
    mutationFn: async (startRunDto: StartRunDto) => {
      try {
        return await api.gauntletControllerStartRun({ startRunDto });
      } catch (e) {
        throw new Error(await getApiErrorMessage(e));
      }
    },
    onSuccess: (data) => {
      setState({
        ...INITIAL_STATE,
        phase: 'PLAYING',
        runId: data.runId,
        score: data.score,
        difficulty: data.difficulty as StartRunDtoDifficultyEnum,
        previewUrl: data.previewUrl || null,
        snippetDuration: data.snippetDuration,
        round: readRound(data.round),
      });
    },
  });

  const guessMutation = useMutation({
    // A second copy would be marked against the next song, and end the run.
    retry: false,
    mutationFn: async (params: GuessParams) => {
      if (!state.runId) throw new Error('No active run');
      try {
        return await api.gauntletControllerSubmitGuess({
          id: state.runId,
          submitGauntletGuessDto: {
            trackId: params.trackId,
            skip: params.skip,
            trackName: params.trackName,
            artistName: params.artistName,
            albumName: params.albumName,
            isrc: params.isrc,
            // Only to an API that knows of rounds: an older one refuses a
            // field it has not heard of.
            round: state.round?.token,
          },
        });
      } catch (e) {
        throw new Error(await getApiErrorMessage(e));
      }
    },
    onError: (_error, params) => {
      // The round is over whether or not the server could be told: it was
      // ended from another tab, or will be from the server's side.
      if (params === TIME_RAN_OUT) {
        setState((prev) => ({ ...prev, phase: 'ENDED', timedOut: true }));
      }
    },
    onSuccess: (result, params) => {
      if (result.runOver) {
        setState((prev) => ({
          ...prev,
          phase: 'ENDED',
          timedOut: params === TIME_RAN_OUT || (result.timedOut ?? false),
          score: result.score,
          isNewPersonalBest: result.isNewPersonalBest ?? false,
          isNewDailyBest: result.isNewDailyBest ?? false,
          guessedTracks:
            result.guessedTracks?.map((track, i) => ({
              name: track.name,
              artistName: track.artistName,
              albumArt: track.albumArt ?? undefined,
              position: i + 1,
            })) ?? null,
          gameOverTrack: result.actualTrack
            ? {
                name: result.actualTrack.name,
                artistName: result.actualTrack.artistName,
                albumArt: result.actualTrack.albumArt ?? undefined,
              }
            : null,
        }));
        // Invalidate personal best so the banner/setup refreshes
        void queryClient.invalidateQueries({
          queryKey: queryKeys.me.status,
        });
      } else {
        setState((prev) => ({
          ...prev,
          score: result.score,
          previewUrl: result.nextPreviewUrl ?? prev.previewUrl,
          snippetDuration: result.nextSnippetDuration ?? prev.snippetDuration,
          round: readRound(result.nextRound),
          recentTracks: [
            ...prev.recentTracks.slice(-5),
            {
              name: result.actualTrack?.name ?? '?',
              artistName: result.actualTrack?.artistName ?? '?',
              albumArt: result.actualTrack?.albumArt ?? undefined,
              position: result.score,
            },
          ],
        }));
      }
    },
  });

  const endMutation = useMutation({
    mutationFn: async () => {
      if (!state.runId) return;
      try {
        await api.gauntletControllerEndRun({ id: state.runId });
      } catch (e) {
        throw new Error(await getApiErrorMessage(e));
      }
    },
    onSuccess: () => {
      setState((prev) => ({ ...prev, phase: 'ENDED' }));
      void queryClient.invalidateQueries({
        queryKey: queryKeys.me.status,
      });
    },
  });

  const startRun = useCallback(
    (startRunDto: StartRunDto) => startMutation.mutate(startRunDto),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [startMutation.mutate],
  );

  const submitGuess = useCallback(
    (params: GuessParams, options?: { onSuccess?: () => void }) =>
      guessMutation.mutate(params, { onSuccess: options?.onSuccess }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [guessMutation.mutate],
  );

  const timeOut = useCallback(
    () => guessMutation.mutate(TIME_RAN_OUT),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [guessMutation.mutate],
  );

  const endRun = useCallback(
    () => endMutation.mutate(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [endMutation.mutate],
  );

  const reset = useCallback(() => setState(INITIAL_STATE), []);

  return {
    ...state,
    startRun,
    submitGuess,
    timeOut,
    endRun,
    reset,
    isStarting: startMutation.isPending,
    isSubmitting: guessMutation.isPending,
    isEnding: endMutation.isPending,
    startError: startMutation.error?.message,
    guessError: guessMutation.error?.message,
  };
}
