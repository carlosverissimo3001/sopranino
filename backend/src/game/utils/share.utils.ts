import { MAX_ROUNDS, GuessResult, ROUND_DURATIONS } from '../consts';
import { GuessHistoryDto } from '../dto/guess/guess-history.dto';

const GUESS_MAPPER: Record<GuessResult, string> = {
  [GuessResult.Correct]: '🟩',
  [GuessResult.Artist]: '🟨',
  [GuessResult.Album]: '🟨',
  [GuessResult.ArtistAndAlbum]: '🟨',
  [GuessResult.Skip]: '⬛',
  [GuessResult.Wrong]: '🔇',
};

/** A round never needed, which is why an early win still fills the grid. */
const UNUSED = '⬜';

/**
 * One letter a guess, for the link. The frontend draws the preview card from it
 * (lib/daily-share.ts), so the two have to agree.
 */
const RESULT_CODE: Record<GuessResult, string> = {
  [GuessResult.Correct]: 'c',
  [GuessResult.Artist]: 'a',
  [GuessResult.Album]: 'a',
  [GuessResult.ArtistAndAlbum]: 'a',
  [GuessResult.Skip]: 's',
  [GuessResult.Wrong]: 'w',
};

/**
 * Converts a guess result to its corresponding emoji for sharing
 */
export function guessToEmoji(result: GuessResult): string {
  return GUESS_MAPPER[result] || '🔇';
}

/** The host alone: a share is read in a chat bubble, and https:// buys nothing there. */
function shareHost(appUrl: string): string {
  return appUrl.replace(/^https?:\/\//, '').replace(/\/+$/, '');
}

/**
 * Builds the shareable text for a completed daily game.
 *
 * Three lines, no blanks: it has to survive a tweet and a chat preview without
 * being truncated, and it must not name the track. The result travels in the
 * link itself, so the card a chat draws from it needs no lookup and the link
 * gives away nothing the text above it does not.
 */
export function buildShareText(params: {
  gameNumber: number;
  isWin: boolean;
  guesses: GuessHistoryDto[];
  /** Days in a row, while this is the win that carries them. */
  streak?: number;
  appUrl: string;
}): string {
  const { gameNumber, isWin, guesses, streak, appUrl } = params;

  const grid = guesses
    .map((g) => guessToEmoji(g.result))
    .join('')
    .concat(UNUSED.repeat(Math.max(0, MAX_ROUNDS - guesses.length)));
  const attempts = isWin ? String(guesses.length) : 'X';
  // One day is not a streak.
  const shownStreak = streak && streak > 1 ? streak : undefined;

  const headline = [
    `sopranino #${gameNumber}`,
    `${attempts}/${MAX_ROUNDS}`,
    isWin && `heard it at ${ROUND_DURATIONS[guesses.length - 1]}s`,
    shownStreak && `🔥${shownStreak}`,
  ].filter(Boolean);
  const code = guesses.map((g) => RESULT_CODE[g.result]).join('');

  return [
    headline.join(' · '),
    grid,
    `${shareHost(appUrl)}/daily/${gameNumber}/${code}${shownStreak ?? ''}`,
  ].join('\n');
}
