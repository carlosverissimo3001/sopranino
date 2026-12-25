import type { ScoreboardPlayerTotalDto } from '@/sdk';

export type GameOutcome = 'won' | 'lost' | 'tied' | 'scoreless';

/**
 * Standings come from the server with whoever left early after everyone who
 * stayed. Only those who stayed can win, and nobody wins with nothing.
 */
export function deriveOutcome(
  standings: ScoreboardPlayerTotalDto[],
  myUserId: string | undefined,
): { outcome: GameOutcome; winners: ScoreboardPlayerTotalDto[] } {
  const stayed = standings.filter((player) => !player.leftEarly);
  const topScore = stayed[0]?.totalScore ?? 0;
  if (topScore === 0) {
    return { outcome: 'scoreless', winners: [] };
  }

  const winners = stayed.filter((player) => player.totalScore === topScore);
  if (!winners.some((player) => player.userId === myUserId)) {
    return { outcome: 'lost', winners };
  }
  return { outcome: winners.length > 1 ? 'tied' : 'won', winners };
}

/** Null for a player with no place: they left early, or nobody scored. */
export function assignRanks(
  standings: ScoreboardPlayerTotalDto[],
): (number | null)[] {
  const { outcome } = deriveOutcome(standings, undefined);

  return standings.map((player) =>
    player.leftEarly || outcome === 'scoreless'
      ? null
      : standings.findIndex((other) => other.totalScore === player.totalScore) +
        1,
  );
}

/**
 * A tie of twenty rendered every name in a four line paragraph, so past three
 * the rest are counted rather than listed. Never just one: that one has a name.
 */
export function formatTiedNames(names: string[]): string {
  if (names.length <= 2) {
    return names.join(' and ');
  }
  const rest = names.length === 3 ? names[2] : `${names.length - 2} others`;
  return `${names[0]}, ${names[1]} and ${rest}`;
}

export function formatPoints(points: number): string {
  return `${points} ${points === 1 ? 'point' : 'points'}`;
}

/** One ground per outcome. It used to hold pulse keyframes; nothing pulses now. */
export const BG_GRADIENTS: Record<GameOutcome, string> = {
  won: `radial-gradient(ellipse 130% 95% at 50% 0%, rgba(250, 204, 21, 0.22) 0%, transparent 52%),
     radial-gradient(ellipse 90% 130% at 80% 100%, rgba(34, 197, 94, 0.16) 0%, transparent 52%)`,
  tied: `radial-gradient(ellipse 130% 90% at 50% 0%, rgba(250, 204, 21, 0.15) 0%, transparent 50%),
     radial-gradient(ellipse 90% 130% at 80% 100%, rgba(29, 185, 84, 0.14) 0%, transparent 50%)`,
  lost: `radial-gradient(ellipse 130% 90% at 50% 0%, rgba(255, 255, 255, 0.1) 0%, transparent 50%),
     radial-gradient(ellipse 90% 130% at 80% 100%, rgba(113, 113, 122, 0.14) 0%, transparent 50%)`,
  scoreless: 'none',
};
