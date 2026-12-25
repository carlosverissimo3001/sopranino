import { GuessHistoryDtoResultEnum as GuessResult } from '@/sdk';
import { SNIPPET_STEPS, formatSeconds } from './snippet-timeline';

/** Mirrors RESULT_CODE in the backend's share utils. */
const RESULTS: Record<string, GuessResult> = {
  c: GuessResult.Correct,
  a: GuessResult.Artist,
  s: GuessResult.Skip,
  w: GuessResult.Wrong,
};

export interface SharedDaily {
  number: number;
  guesses: GuessResult[];
  won: boolean;
  /** Only two days or more are worth saying. */
  streak?: number;
}

/**
 * Reads a shared result back out of its link, or nothing when the link was
 * cut short or typed by hand: a win ends at its first right answer, and a loss
 * uses every round.
 */
export function readSharedDaily(
  number: string,
  result: string,
): SharedDaily | null {
  const parts = /^([asw]*)(c?)(\d{0,5})$/.exec(result);
  if (!parts || !/^\d{1,6}$/.test(number)) return null;

  const [, misses, hit, streak] = parts;
  const code = misses + hit;
  const won = hit === 'c';
  if (code.length > SNIPPET_STEPS.length) return null;
  if (!won && code.length < SNIPPET_STEPS.length) return null;

  return {
    number: Number(number),
    guesses: [...code].map((letter) => RESULTS[letter]),
    won,
    streak: won && Number(streak) > 1 ? Number(streak) : undefined,
  };
}

/** What the result amounts to, in words. */
export function sharedDailyLine({ guesses, won }: SharedDaily): string {
  return won
    ? `Got it after hearing ${formatSeconds(SNIPPET_STEPS[guesses.length - 1])}`
    : 'This one got away';
}

export function sharedDailyScore({ guesses, won }: SharedDaily): string {
  return `${won ? guesses.length : 'X'}/${SNIPPET_STEPS.length}`;
}
