import { GuessHistoryDtoResultEnum as GuessResult, type HintDto } from '@/sdk';
import type { Guessed } from './guess-match';

interface RoundNow {
  currentRound: number;
  maxRounds: number;
  snippetDuration: number;
  guesses: Guessed[];
}

const RESULT_LINE: Partial<Record<GuessResult, string>> = {
  [GuessResult.Wrong]: 'Wrong',
  [GuessResult.Artist]: 'Right artist, wrong song',
  [GuessResult.Album]: 'Right album, wrong song',
  [GuessResult.ArtistAndAlbum]: 'Right artist and album, wrong song',
};

/**
 * What the last guess did, in words, for a player who cannot see the bar turn
 * red or the page shake. `newHint` is the one that guess unlocked.
 */
export function roundStatus(
  round: RoundNow,
  isOver: boolean,
  newHint?: HintDto,
): string {
  const last = round.guesses.at(-1);
  if (!last?.result) return '';

  if (last.result === GuessResult.Correct) {
    const tries = round.guesses.length;
    return `Got it in ${tries} ${tries === 1 ? 'try' : 'tries'}`;
  }

  const song = [last.trackName, last.artistName].filter(Boolean).join(' by ');
  const outcome =
    last.result === GuessResult.Skip
      ? 'Skipped'
      : [RESULT_LINE[last.result] ?? 'Wrong', song].filter(Boolean).join(': ');
  if (isOver) return `${outcome}. Not this time.`;

  const parts = [
    outcome,
    `Round ${Math.min(round.currentRound + 1, round.maxRounds)} of ${round.maxRounds}, ${round.snippetDuration}-second snippet`,
  ];
  if (newHint?.value)
    parts.push(`New hint: ${newHint.label}, ${newHint.value}`);
  return `${parts.join('. ')}.`;
}
