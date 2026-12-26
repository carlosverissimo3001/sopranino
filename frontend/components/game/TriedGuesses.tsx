import { GuessHistoryDtoResultEnum as GuessResult } from '@/sdk';
import type { RoundGuess } from './GameRoundView';
import { getGuessResultStyle } from './guess-result-styles';

/**
 * The songs already ruled out, newest first, so nobody spends a try on one
 * twice. One line on a phone, held from the start so the cover never shrinks.
 */
export function TriedGuesses({ guesses }: { guesses: RoundGuess[] }) {
  const tried = guesses
    .filter(
      (guess) =>
        guess.trackName && guess.result && guess.result !== GuessResult.Skip,
    )
    .reverse();

  return (
    <div className="mt-2 h-4 sm:mt-3 sm:h-auto">
      {tried.length > 0 && (
        <ul
          aria-label="Already tried"
          className="flex gap-x-4 gap-y-1 overflow-x-auto px-1 text-xs leading-4 [scrollbar-width:none] sm:flex-wrap sm:justify-center"
        >
          {tried.map((guess, index) => {
            const style = getGuessResultStyle(guess.result);
            return (
              <li
                key={`${tried.length - index}-${guess.trackId}`}
                className="flex min-w-0 max-w-[75%] shrink-0 items-center gap-1.5"
              >
                <span
                  aria-hidden
                  className={`h-1.5 w-1.5 shrink-0 rounded-full ${style.dotClass}`}
                />
                <s className="truncate text-fg/55 decoration-fg/40">
                  {guess.trackName}
                  {guess.artistName && ` - ${guess.artistName}`}
                </s>
                <span className="sr-only">{style.label}</span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
