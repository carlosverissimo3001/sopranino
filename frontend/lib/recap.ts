import type { RecapDto } from '@/sdk';

/** When the home page stops pointing at the recap. The page itself stays. */
const RECAP_BANNER_ENDS = Date.UTC(2027, 0, 16);

export function isRecapSeason(now: number = Date.now()): boolean {
  return now < RECAP_BANNER_ENDS;
}

export interface RecapFact {
  value: string;
  label: string;
}

/**
 * The smaller numbers of the year, for the page and the image both. The page
 * says "you" and the image says "I", so these say neither. A mode
 * the player never touched is left out: a zero would read as a bad score.
 */
export function recapFacts(recap: RecapDto): RecapFact[] {
  const facts: (RecapFact | false)[] = [
    recap.firstTryWins > 0 && {
      value: String(recap.firstTryWins),
      label: 'named from a tenth of a second',
    },
    recap.topDecade !== undefined && {
      value: `${recap.topDecade}s`,
      label: 'strongest decade',
    },
    recap.bestDailyStreak > 1 && {
      value: `${recap.bestDailyStreak} days`,
      label: 'longest daily streak',
    },
    recap.bestSpeedRun > 0 && {
      value: String(recap.bestSpeedRun),
      label: 'in a row on the best speed run',
    },
    recap.roomsPlayed > 0 && {
      value: String(recap.roomsPlayed),
      label:
        recap.roomsPlayed === 1
          ? 'multiplayer room played'
          : 'multiplayer rooms played',
    },
  ];
  return facts.filter((fact) => fact !== false);
}

export function songs(count: number): string {
  return count === 1 ? '1 song' : `${count.toLocaleString('en')} songs`;
}
