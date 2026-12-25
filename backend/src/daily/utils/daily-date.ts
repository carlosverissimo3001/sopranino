import { addDays, eachDayOfInterval, format } from 'date-fns';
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

/** The last place on Earth to leave a date. The sign is backwards: UTC-12. */
const LAST_TIMEZONE = 'Etc/GMT+12';
/** The first place to reach one, at UTC+14. */
const FIRST_TIMEZONE = 'Pacific/Kiritimati';

/**
 * Every date somebody is on right now, two or three of them, and `daysAhead`
 * more after the newest. Oldest first, so what is needed soonest is filled
 * first.
 */
export function dailyDatesThrough(
  daysAhead: number,
  now: Date = new Date(),
): Date[] {
  const last = addDays(
    new TZDate(dailyDateIn(FIRST_TIMEZONE, now), 'UTC'),
    daysAhead,
  );
  return eachDayOfInterval({
    start: new TZDate(dailyDateIn(LAST_TIMEZONE, now), 'UTC'),
    end: last,
  }).map((date) => new Date(date.getTime()));
}
