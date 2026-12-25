'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { motion } from 'framer-motion';
import { X } from 'lucide-react';
import { GuessHistoryDtoResultEnum as GuessResult } from '@/sdk';
import { coachMarkSeen, markCoachMarkSeen } from '@/lib/first-round';
import { formatSeconds } from '@/lib/snippet-timeline';
import { GUESS_RESULT_STYLE } from './guess-result-styles';
import type { RoundData } from './GameRoundView';

interface FirstRoundTitleProps {
  heading: ReactNode;
  /** Until the tap that starts the round, the heading is on screen. */
  showHeading: boolean;
  round: RoundData;
  isOver: boolean;
}

/**
 * What stands above a visitor's first round, where the mode and difficulty
 * pickers go once they have finished one. It is as tall as those are, whatever
 * it holds, so the round below keeps its place from the first tap onwards.
 */
export function FirstRoundTitle({
  heading,
  showHeading,
  round,
  isOver,
}: FirstRoundTitleProps) {
  return (
    <div className="mb-5 flex h-[92px] flex-col items-center justify-center sm:mb-8 sm:h-[76px]">
      <h1
        className={
          showHeading
            ? 'text-balance text-center text-2xl font-black leading-[1.15] tracking-tighter text-fg sm:text-3xl sm:leading-[1.15]'
            : 'sr-only'
        }
      >
        {heading}
      </h1>
      {!showHeading && !isOver && (
        <>
          {/* Here before the tip is, or a screen reader would not announce it. */}
          <div
            role="status"
            className="flex w-full min-h-0 flex-1 justify-center"
          >
            {round.guesses.length === 1 && (
              <CoachMark snippetDuration={round.snippetDuration} />
            )}
          </div>
          <p className="text-xs font-medium text-fg/50">
            Round {Math.min(round.currentRound + 1, round.maxRounds)} of{' '}
            {round.maxRounds}
          </p>
        </>
      )}
    </div>
  );
}

/**
 * Said after the first miss, when there is a mark on the bar to point at, and
 * gone with the second. Mounted only then, so storage is safe to read.
 */
function CoachMark({ snippetDuration }: { snippetDuration: number }) {
  const [open, setOpen] = useState(() => !coachMarkSeen());
  useEffect(() => markCoachMarkSeen(), []);

  if (!open) return null;

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.2 }}
      className="flex h-fit items-center gap-1 rounded-xl border border-fg/10 bg-fg/5 py-1 pl-3 pr-1 text-xs leading-snug text-fg/70"
    >
      <div>
        <p>
          A yellow mark {/* The mark itself, as the bar draws it. */}
          <span
            aria-hidden
            className={`mx-0.5 inline-block h-3 w-0.5 rounded-full align-[-2px] ${GUESS_RESULT_STYLE[GuessResult.Artist].barClass}`}
          />{' '}
          means right artist.
        </p>
        <p>
          You now hear {formatSeconds(snippetDuration)}. Every miss adds more.
        </p>
      </div>
      <button
        type="button"
        onClick={() => setOpen(false)}
        aria-label="Dismiss tip"
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-fg/50 transition-colors hover:text-fg touch-manipulation"
      >
        <X className="h-4 w-4" />
      </button>
    </motion.div>
  );
}
