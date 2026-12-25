/** How long a player is kept waiting while songs are tried for audio. */
export const PICK_BUDGET_MS = 15_000;

/**
 * Trying a song can cost several lookups of five seconds each, and a pick may
 * try dozens. When Deezer is slow that is minutes, so a pick stops starting new
 * tries once its budget is spent. The try under way still finishes.
 */
export function pickDeadline(budgetMs = PICK_BUDGET_MS): () => boolean {
  const deadline = Date.now() + budgetMs;
  return () => Date.now() >= deadline;
}
