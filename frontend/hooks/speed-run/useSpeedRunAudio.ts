'use client';

import { useRef, useEffect, useCallback, useState } from 'react';
import { useGameAudio } from '@/hooks/game/useGameAudio';

const PLAYS_KEY = 'speed-run-plays';

/** Kept for the tab, or a reload would hand the plays back. */
function readPlays(roundToken: string): number {
  try {
    const [token, plays] = (sessionStorage.getItem(PLAYS_KEY) ?? '').split(' ');
    return token === roundToken ? Number(plays) : 0;
  } catch {
    return 0;
  }
}

function writePlays(roundToken: string, plays: number): void {
  try {
    sessionStorage.setItem(PLAYS_KEY, `${roundToken} ${plays}`);
  } catch {
    // Storage is off; the count still holds until a reload.
  }
}

interface UseGauntletAudioOptions {
  previewUrl: string | null | undefined;
  snippetDuration: number;
  volume: number;
  runEnded: boolean;
  /** Absent from an API without a clock, which does not count plays either. */
  round: { token: string; maxPlays: number } | null;
}

/**
 * Audio hook for gauntlet mode. Adapts useGameAudio for single-snippet play with
 * auto-advance: after the first manual play, new tracks play once they load.
 */
export function useGauntletAudio({
  previewUrl,
  snippetDuration,
  volume,
  runEnded,
  round,
}: UseGauntletAudioOptions) {
  const hasPlayedOnceRef = useRef(false);
  const loadingUrlRef = useRef<string | null>(null);
  /** The song that has loaded, or never will: either way there is no wait left. */
  const [settledUrl, setSettledUrl] = useState<string | null>(null);

  const [counted, setCounted] = useState<{ token: string; plays: number }>();
  const roundToken = round?.token;
  const plays = !roundToken
    ? 0
    : counted?.token === roundToken
      ? counted.plays
      : readPlays(roundToken);
  const playsLeft = round ? Math.max(round.maxPlays - plays, 0) : null;

  // isGameOver=false: never trigger the "play full song" behavior from useGameAudio
  const audio = useGameAudio({
    previewUrl,
    isGameOver: false,
    snippetDuration,
    // The clip is cut to the snippet, so there is nothing past it to look at.
    maxSnippetDuration: snippetDuration,
    volume,
  });

  const { playSnippet, snippetStatus } = audio;

  const playCounted = useCallback(() => {
    if (playsLeft === 0) return;
    if (roundToken) {
      writePlays(roundToken, plays + 1);
      setCounted({ token: roundToken, plays: plays + 1 });
    }
    playSnippet();
  }, [playSnippet, plays, playsLeft, roundToken]);

  // Wrap playSnippet to track that the user has manually played at least once
  const playSnippetWithTracking = useCallback(() => {
    hasPlayedOnceRef.current = true;
    playCounted();
  }, [playCounted]);

  // Auto-play when a new previewUrl arrives (correct guess → next track)
  useEffect(() => {
    if (!previewUrl || runEnded) return;
    if (snippetStatus === 'decoding') {
      loadingUrlRef.current = previewUrl;
      return;
    }
    // For one render after the song changes, the status is still the last one's.
    if (loadingUrlRef.current !== previewUrl) return;
    if (settledUrl === previewUrl) return;
    setSettledUrl(previewUrl);

    if (!hasPlayedOnceRef.current) return; // First track: wait for manual play
    playCounted();
  }, [previewUrl, runEnded, playCounted, snippetStatus, settledUrl]);

  return {
    ...audio,
    playSnippet: playSnippetWithTracking,
    playsLeft,
    isSettled: !!previewUrl && settledUrl === previewUrl,
  };
}
