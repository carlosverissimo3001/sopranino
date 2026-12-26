import { TrackGroupDtoTypeEnum } from '@/sdk';
import type { TrackGroupDto } from '@/sdk';

/** What the sets that come and go are called together. */
export const EVENT_KIND_LABEL = 'Limited time';

/** A set's name as a player reads it ("UK chart"). */
export function setLabel(set: Pick<TrackGroupDto, 'name' | 'type'>): string {
  return set.type === TrackGroupDtoTypeEnum.Chart
    ? `${set.name} chart`
    : set.name;
}

/** What the round is asking, in the set's own terms. */
export function guessLine(set: Pick<TrackGroupDto, 'name' | 'type'>): string {
  switch (set.type) {
    case TrackGroupDtoTypeEnum.Artist:
      // "The Weeknd's", but "Harry Styles'".
      return `Guess ${set.name}${set.name.endsWith('s') ? '’' : '’s'} song`;
    case TrackGroupDtoTypeEnum.Chart:
      return `Guess a song from the ${set.name} chart`;
    // Its name is a title, "Hits of 2026", which no "Guess a … song" can hold.
    case TrackGroupDtoTypeEnum.Event:
      return `${set.name}: guess the song`;
    default:
      return `Guess a ${set.name} song`;
  }
}

/**
 * The last day a limited-time set can be played. It ends at midnight UTC, so
 * the day before is the last one, and reading it in UTC gives everyone the
 * same date whatever their own clock says.
 */
export function untilLabel(endsAt: Date): string {
  const lastDay = new Date(endsAt.getTime() - 1);
  return `Until ${lastDay.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  })}`;
}
