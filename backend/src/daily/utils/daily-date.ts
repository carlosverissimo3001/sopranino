import { format } from 'date-fns';
import { TZDate } from '@date-fns/tz';

/**
 * The date whose daily a player is on: their own calendar date, as the
 * midnight-UTC instant the daily_tracks and daily_date columns key a date
 * by. The countdown and the streak already turn over at the player's
 * midnight, so the song has to as well, or the two disagree about which
 * day a player is on.
 */
export function dailyDateIn(timezone: string, now: Date = new Date()): Date {
  return new Date(
    `${format(new TZDate(now, timezone), 'yyyy-MM-dd')}T00:00:00Z`,
  );
}
