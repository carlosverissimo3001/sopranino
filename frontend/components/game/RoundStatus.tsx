'use client';

import { useEffect, useRef, useState } from 'react';
import type { HintDto } from '@/sdk';
import { roundStatus } from '@/lib/round-status';
import type { RoundData } from './GameRoundView';

interface RoundStatusProps {
  round: RoundData;
  isOver: boolean;
  /** No round yet, or one still loading. */
  waiting: boolean;
  /** A guess on its way has no result yet, so nothing is said until it lands. */
  pending: boolean;
  hints: HintDto[];
}

/**
 * Speaks each guess's result, once. It stays mounted for the whole page, since
 * a live region added along with its text is often not read.
 */
export function RoundStatus({
  round,
  isOver,
  waiting,
  pending,
  hints,
}: RoundStatusProps) {
  const [text, setText] = useState('');
  // Counted from what the round arrived with: one resumed is not news.
  const seen = useRef<{ guesses: number; hints: number } | null>(null);

  useEffect(() => {
    if (waiting) seen.current = null;
    if (waiting || pending) return;
    const now = { guesses: round.guesses.length, hints: hints.length };
    const before = seen.current ?? now;
    seen.current = now;
    if (round.guesses.length > before.guesses) {
      const newHint = hints.length > before.hints ? hints.at(-1) : undefined;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- An announcement of a change, which only an effect can see
      setText(roundStatus(round, isOver, newHint));
    } else if (before === now || now.guesses < before.guesses) {
      setText('');
    }
  }, [round, isOver, waiting, pending, hints]);

  return (
    <p role="status" className="sr-only">
      {text}
    </p>
  );
}
