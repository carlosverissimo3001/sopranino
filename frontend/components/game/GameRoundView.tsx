'use client';

import { useCallback, useEffect, useRef, type ReactNode } from 'react';
import { motion, AnimatePresence, Variants } from 'framer-motion';
import { useImageColor } from '@/hooks/misc/useImageColor';
import { useAboveKeyboard } from '@/hooks/game/useAboveKeyboard';
import { useIsBelowSm } from '@/hooks/useIsBelowSm';
import type { useGameAudio } from '@/hooks/game/useGameAudio';
import { useUserPreferences } from '@/hooks/user-preferences/useUserPreferences';
import type { GuessHistoryDtoResultEnum, HintDto, TrackOptionDto } from '@/sdk';
import { AlbumArtReveal } from './AlbumArtReveal';
import { AudioDebugPanel } from './AudioDebugPanel';
import { GuessHistoryList } from './GuessHistoryList';
import { GuessInput, type GuessSearchState } from './GuessInput';
import { HintPanel } from './HintPanel';
import { markRoundFinished } from '@/lib/first-round';
import { knownFromGuesses } from '@/lib/guess-match';
import { PlaySnippetButton } from './PlaySnippetButton';
import { RoundProgressBar } from './RoundProgressBar';
import { RoundStatus } from './RoundStatus';
import { StartingLine } from './StartingRound';
import { TriedGuesses } from './TriedGuesses';
import { SNIPPET_STEPS } from '@/lib/snippet-timeline';
import { GameStatsDtoModeEnum as GameMode } from '../../sdk';

const SHAKE_VARIANTS: Variants = {
  shake: {
    x: [0, -12, 12, -12, 12, -6, 6, 0],
    transition: { duration: 0.5, ease: 'easeOut' },
  },
};

const NO_HINTS: HintDto[] = [];

/** A round before there is one: the frame drawn while waiting or idle. */
export const EMPTY_ROUND: RoundData = {
  previewUrl: null,
  albumImageUrl: null,
  currentRound: 0,
  maxRounds: SNIPPET_STEPS.length,
  guesses: [],
  snippetSteps: [...SNIPPET_STEPS],
  snippetDuration: SNIPPET_STEPS[0],
  hints: [],
};

export interface RoundGuess {
  trackId?: string | null;
  trackName?: string | null;
  artistName?: string | null;
  result: GuessHistoryDtoResultEnum | null;
}

/** What every mode knows about the song being guessed. */
export interface RoundData {
  previewUrl?: string | null;
  /** The cover to blur. Absent where a mode does not send it mid-round. */
  albumImageUrl?: string | null;
  /** The answer's cover, which tints the background once the round is over. */
  answerImageUrl?: string | null;
  currentRound: number;
  maxRounds: number;
  guesses: RoundGuess[];
  snippetSteps: number[];
  snippetDuration: number;
  hints?: HintDto[];
  choices?: TrackOptionDto[];
}

export interface RoundGuessControls {
  search: GuessSearchState;
  onSubmit: () => void;
  onSkip: () => void;
  submitPending: boolean;
  gameMode: GameMode;
}

interface GameRoundViewProps {
  round: RoundData;
  isOver: boolean;
  shouldShake?: boolean;
  audio: ReturnType<typeof useGameAudio>;
  guess: RoundGuessControls;
  header: ReactNode;
  /** Above the progress bar. The page decides whether it stays once over. */
  title?: ReactNode;
  /** Takes the guess box's place once the round is over. */
  reveal: ReactNode;
  /** Changes per song, so a new round's reveal animates in again. */
  roundKey?: string | number;
  /** Multiplayer sends no cover mid-round, so it gets the play button. */
  showCover?: boolean;
  /** No round has been started yet: play starts one, and there is nothing to guess. */
  idle?: boolean;
  /** Said in the hints' row while idle, when there are none to show. */
  idleLine?: ReactNode;
  /** A round is being started: what the waiting frame says it is picking. */
  startingLine?: string;
}

/**
 * How a round looks while it is played, for every mode that plays rounds. Each
 * page owns its data, its header and what the reveal says; the round is here.
 */
export function GameRoundView({
  round,
  isOver,
  shouldShake = false,
  audio,
  guess,
  header,
  title,
  reveal,
  roundKey = 0,
  showCover = true,
  idle = false,
  idleLine,
  startingLine,
}: GameRoundViewProps) {
  const starting = startingLine !== undefined;
  const { data: preferences } = useUserPreferences();
  const cover = showCover && (preferences?.showAlbumHint ?? true);
  const showTextHints = preferences?.showTextHints ?? true;
  const showGuessHistory = preferences?.showGuessHistory ?? true;

  const {
    previewUrl: audioUrl,
    audioRef,
    fullAudioRef,
    isPlaying,
    playSnippet,
    pauseSnippet,
    snippetProgress,
    snippetPeaks,
  } = audio;

  // Every mode's rounds end here, and any of them teaches the game.
  useEffect(() => {
    if (isOver) markRoundFinished();
  }, [isOver]);

  // The guess box leaves with the round, and whatever had focus goes with it.
  // Not when the page opens on a finished round: nobody was in the box then.
  const played = useRef(false);
  useEffect(() => {
    if (!isOver) played.current = true;
  }, [isOver]);
  const focusReveal = useCallback((node: HTMLDivElement | null) => {
    if (!node || !played.current) return;
    const { activeElement } = document;
    if (!activeElement || activeElement === document.body)
      node.focus({ preventScroll: true });
  }, []);

  // Pinned to the bottom on a phone, which is where the keyboard comes up.
  const guessBox = useRef<HTMLDivElement>(null);
  useAboveKeyboard(guessBox, useIsBelowSm() && !isOver);

  const albumArtColor = useImageColor(isOver ? round.answerImageUrl : null);

  return (
    <div
      className="min-h-[100svh] overflow-x-clip"
      style={{ background: 'rgb(var(--bg))' }}
    >
      <div
        className="fixed inset-0 -z-10 pointer-events-none"
        style={{
          background: `radial-gradient(ellipse 120% 80% at 50% 0%, ${albumArtColor} 0%, transparent 50%),
             radial-gradient(ellipse 80% 120% at 80% 100%, rgba(29, 185, 84, 0.08) 0%, transparent 50%),
             radial-gradient(ellipse 80% 80% at 20% 80%, rgba(29, 185, 84, 0.05) 0%, transparent 45%)`,
        }}
      />

      <motion.div
        variants={SHAKE_VARIANTS}
        animate={shouldShake ? 'shake' : ''}
        className="p-3 sm:p-6 md:p-8 lg:p-10 relative z-10 flex flex-col min-h-[100svh] safe-area-inset"
      >
        <div className="max-w-2xl mx-auto w-full flex-1 flex flex-col">
          {header}
          {title}

          <RoundStatus
            round={round}
            isOver={isOver}
            waiting={idle || starting}
            pending={guess.submitPending}
            hints={showTextHints ? (round.hints ?? NO_HINTS) : NO_HINTS}
          />

          <AudioDebugPanel />

          {/* `||`, not `??`: an empty src makes the browser refetch the page. */}
          <audio
            ref={audioRef}
            src={audioUrl || undefined}
            preload="auto"
            crossOrigin="anonymous"
          />
          {isOver && audioUrl && (
            <audio
              ref={fullAudioRef}
              src={audioUrl}
              preload="none"
              loop={false}
            />
          )}

          {starting && <StartingLine text={startingLine} />}

          {!isOver && (
            <RoundProgressBar
              currentRound={round.currentRound}
              guesses={round.guesses}
              totalRounds={round.maxRounds}
              snippetSteps={round.snippetSteps}
              progress={snippetProgress}
              peaks={snippetPeaks}
              isPlaying={isPlaying}
              waiting={starting}
            />
          )}

          <div
            className={
              isOver ? 'contents' : 'flex min-h-0 flex-1 flex-col sm:contents'
            }
          >
            {!isOver && cover && (
              <AlbumArtReveal
                albumImageUrl={round.albumImageUrl}
                isPlaying={isPlaying}
                onPlay={playSnippet}
                onPause={pauseSnippet}
                idle={idle}
                waiting={starting}
              />
            )}

            {!isOver && (
              <div className={cover ? 'hidden sm:block' : undefined}>
                <PlaySnippetButton
                  className="mb-4 sm:mb-9 md:mb-11"
                  snippetDuration={round.snippetDuration}
                  isPlaying={isPlaying}
                  onPlay={playSnippet}
                  onPause={pauseSnippet}
                  disabled={starting}
                />
              </div>
            )}

            {!isOver &&
              showTextHints && (
                // The hint row is held from the start on a phone, so the
                // cover does not shrink as they arrive.
                <div className="relative min-h-[2.875rem] sm:min-h-0">
                  {idle ? (
                    idleLine
                  ) : (
                    <HintPanel
                      hints={round.hints ?? []}
                      currentRound={round.currentRound}
                      known={knownFromGuesses(round.guesses)}
                    />
                  )}
                </div>
              )}
          </div>

          <AnimatePresence mode="wait">
            {isOver ? (
              <motion.div
                key={`reveal-${roundKey}`}
                ref={focusReveal}
                tabIndex={-1}
                className="outline-none"
                initial={{ opacity: 0, scale: 0.98 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.98 }}
                transition={{ duration: 0.35, ease: [0.25, 0.46, 0.45, 0.94] }}
              >
                {reveal}
              </motion.div>
            ) : (
              <div
                key={`guess-${roundKey}`}
                ref={guessBox}
                className="sticky bottom-0 z-20 order-last -mx-3 mt-auto bg-[rgb(var(--bg))] px-3 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:relative sm:order-none sm:mx-0 sm:mt-0 sm:bg-transparent sm:p-0"
              >
                <GuessInput
                  pinned
                  search={guess.search}
                  onSubmit={guess.onSubmit}
                  onSkip={guess.onSkip}
                  submitPending={guess.submitPending}
                  nextSnippetDuration={
                    round.snippetSteps[round.currentRound + 1]
                  }
                  choices={round.choices}
                  gameMode={guess.gameMode}
                  disabled={idle || starting}
                  disabledHint={starting ? 'Search for a song...' : undefined}
                />
                {showGuessHistory && <TriedGuesses guesses={round.guesses} />}
              </div>
            )}
          </AnimatePresence>

          {/* After the round only: during it the full list pushed the search
              down, so the box carries the short one. */}
          {showGuessHistory && isOver && (
            <GuessHistoryList guesses={round.guesses} isGameOver />
          )}
        </div>
      </motion.div>
    </div>
  );
}
