import { Trophy } from 'lucide-react';
import type { ScoreboardPlayerTotalDto } from '@/sdk';
import {
  formatPoints,
  formatTiedNames,
  type GameOutcome,
} from './results-utils';

interface ResultsHeaderProps {
  outcome: GameOutcome;
  /** Everyone on the top score. Empty when nobody scored. */
  winners: ScoreboardPlayerTotalDto[];
  /** Somebody scored and then left, so "nobody scored" would not be true. */
  onlyLeaversScored: boolean;
  personalScore?: number;
}

export function ResultsHeader({
  outcome,
  winners,
  onlyLeaversScored,
  personalScore,
}: ResultsHeaderProps) {
  if (outcome === 'scoreless') {
    return (
      <header className="mb-6 text-center">
        <h1
          aria-live="polite"
          className="text-3xl font-black text-fg sm:text-4xl"
        >
          No winner this time
        </h1>
        <p className="mt-2 text-fg/60">
          {onlyLeaversScored
            ? 'Nobody who stayed got a song'
            : 'Nobody got a song'}
        </p>
      </header>
    );
  }

  const topScore = winners[0].totalScore;
  const names = formatTiedNames(winners.map((player) => player.displayName));

  if (outcome === 'won') {
    return (
      // The avatar, the crown and the score all appear again in the first
      // standing a few pixels below. One line here, not a podium.
      <header className="mb-6 text-center">
        <h1
          aria-live="polite"
          className="text-3xl font-black text-fg sm:text-4xl"
        >
          You Won!
        </h1>
        <p className="mt-2 flex items-center justify-center gap-1.5 text-fg/50">
          <Trophy className="h-4 w-4 text-yellow-400" />
          Final score{' '}
          <span className="font-black tabular-nums text-yellow-400">
            {topScore}
          </span>
        </p>
      </header>
    );
  }

  if (outcome === 'tied') {
    return (
      <header className="mb-6 text-center">
        <h1
          aria-live="polite"
          className="text-3xl font-black text-fg sm:text-4xl"
        >
          It&apos;s a Tie!
        </h1>
        <p className="mt-2 text-fg/60">
          <span className="font-semibold text-yellow-400">{names}</span>{' '}
          finished with{' '}
          <span className="font-semibold text-yellow-400">
            {formatPoints(topScore)}
          </span>
        </p>
      </header>
    );
  }

  return (
    <header className="mb-6 text-center">
      <h1
        aria-live="polite"
        className="text-3xl font-black text-fg sm:text-4xl"
      >
        Good Game!
      </h1>
      <p className="mt-2 text-fg/60">
        <span className="font-semibold text-zinc-200">{names}</span>{' '}
        {winners.length > 1 ? 'tie' : 'wins'} with{' '}
        <span className="font-semibold text-zinc-100">
          {formatPoints(topScore)}
        </span>
      </p>
      {personalScore !== undefined && (
        <p className="mt-2 text-sm text-fg/40">
          Your score:{' '}
          <span className="font-semibold text-spotify-green">
            {personalScore}
          </span>
        </p>
      )}
    </header>
  );
}
