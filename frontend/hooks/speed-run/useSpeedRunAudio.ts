'use client';

import { useRef, useEffect, useCallback } from 'react';
import { useGameAudio } from '@/hooks/game/useGameAudio';

interface UseGauntletAudioOptions {
  previewUrl: string | null | undefined;
  snippetDuration: number;
  volume: number;
  runEnded: boolean;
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
}: UseGauntletAudioOptions) {
  const hasPlayedOnceRef = useRef(false);
  const loadingUrlRef = useRef<string | null>(null);
  const autoPlayedUrlRef = useRef<string | null>(null);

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

  // Wrap playSnippet to track that the user has manually played at least once
  const playSnippetWithTracking = useCallback(() => {
    hasPlayedOnceRef.current = true;
    playSnippet();
  }, [playSnippet]);

  // Auto-play when a new previewUrl arrives (correct guess → next track)
  useEffect(() => {
    if (!previewUrl || runEnded) return;
    if (snippetStatus === 'decoding') {
      loadingUrlRef.current = previewUrl;
      return;
    }
    // For one render after the song changes, the status is still the last one's.
    if (loadingUrlRef.current !== previewUrl) return;
    if (autoPlayedUrlRef.current === previewUrl) return;
    autoPlayedUrlRef.current = previewUrl;

    if (!hasPlayedOnceRef.current) return; // First track: wait for manual play
    playSnippet();
  }, [previewUrl, runEnded, playSnippet, snippetStatus]);

  return {
    ...audio,
    playSnippet: playSnippetWithTracking,
  };
}
