/**
 * Every hour, though a run nearly always finds nothing to do. When Deezer is
 * down the next run is the retry, and there are days of them to spare.
 */
export const DAILY_TRACK_FILL_CRON = '10 * * * *';

/** How far past the newest date anyone is on the songs are picked. */
export const DAILY_TRACK_DAYS_AHEAD = 7;

/**
 * One date is filled at a time, everywhere: two at once could each pick the
 * same song without seeing the other's. The lock outlasts a normal fill, and
 * lapses by itself if whoever holds it dies.
 */
export const DAILY_TRACK_LOCK_KEY = 'daily-track:fill';
export const DAILY_TRACK_LOCK_MS = 15_000;

/**
 * How long to wait for another's fill before going ahead without the lock. A
 * player may be waiting, and the date still ends up with a single song.
 */
export const DAILY_TRACK_LOCK_WAIT_MS = 4_000;
export const DAILY_TRACK_LOCK_POLL_MS = 150;

/** A song cannot come round again inside a month. */
export const DAILY_TRACK_EXCLUSION_DAYS = 30;

/**
 * Pool rows carry no preview, so a pick is only written once its audio has
 * resolved at least once. A track that will not play is set aside and another
 * drawn.
 */
export const DAILY_TRACK_PICK_ATTEMPTS = 5;

/** The one song everyone plays: mostly Easy, Medium on the other days. */
export const DAILY_TRACK_EASY_SHARE = 0.7;
