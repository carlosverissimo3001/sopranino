import { ConflictException } from '@nestjs/common';

/**
 * Refuses a guess meant for a round that has already been played: the second
 * press of a double tap, another tab, a request sent again because the answer
 * to the first was lost. Any of them would otherwise be spent on the next
 * round, which the player has not heard yet.
 *
 * A page loaded before rounds were sent does not say, and is let through.
 */
export function assertRoundIsCurrent(
  round: number | undefined,
  currentRound: number,
): void {
  if (round !== undefined && round !== currentRound) {
    throw new ConflictException('This round was already answered');
  }
}
