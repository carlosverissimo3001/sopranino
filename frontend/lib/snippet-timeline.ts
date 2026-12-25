/** Mirrors ROUND_DURATIONS in the backend's game consts. */
export const SNIPPET_STEPS = [0.1, 1, 2, 4, 7, 12] as const;

export const FULL_SNIPPET = SNIPPET_STEPS[SNIPPET_STEPS.length - 1];

/**
 * How much of the song a round revealed.
 *
 * Every round replays from the same offset and simply runs longer, so round 2
 * is one second of the song, not the 0.1 plus a second.
 */
export function snippetSeconds(round: number): number {
  const index = Math.min(Math.max(round, 1), SNIPPET_STEPS.length) - 1;
  return SNIPPET_STEPS[index];
}

/** "0.1s" rather than "0.1000000000001s". */
export function formatSeconds(seconds: number): string {
  return `${Number.isInteger(seconds) ? seconds : seconds.toFixed(1)}s`;
}

const COUNT_WORDS = ['One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven'];

/**
 * The whole game, for somebody who has never played it. Sentence by sentence,
 * so that a narrow screen breaks the line between them.
 */
export function gameInOneLine(
  steps: readonly number[] = SNIPPET_STEPS,
): string[] {
  const tries = COUNT_WORDS[steps.length - 1] ?? steps.length;
  return [
    `You'll hear ${steps[0]} seconds.`,
    'Name the song.',
    `${tries} tries, each one longer.`,
  ];
}
