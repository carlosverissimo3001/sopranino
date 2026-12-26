import { GauntletDifficulty } from '@prisma/client';
import { ROUND_DURATIONS } from '../game/consts';

/**
 * Rungs of the game's own ladder, so a length here means what it means
 * anywhere else in the app.
 *
 * The two ends are left out on purpose. A tenth of a second is round one of a
 * game with five chances behind it; here one miss ends the run, so it would be
 * a coin flip rather than a difficulty. And twelve seconds is nobody's idea of
 * a speed run.
 */
export const GAUNTLET_SNIPPET_DURATIONS: Record<GauntletDifficulty, number> = {
  [GauntletDifficulty.EASY]: ROUND_DURATIONS[4],
  [GauntletDifficulty.MEDIUM]: ROUND_DURATIONS[3],
  [GauntletDifficulty.HARD]: ROUND_DURATIONS[2],
  [GauntletDifficulty.EXPERT]: ROUND_DURATIONS[1],
};

/** Number of random playlist batches to sample when picking the next track */
export const GAUNTLET_MAX_SAMPLING_BATCHES = 5;

/** Max candidates to try for a preview URL within a single batch */
export const GAUNTLET_MAX_PREVIEW_ATTEMPTS = 15;

/** Where previews are served from: Deezer, iTunes, and Spotify's old ones. */
export const GAUNTLET_PREVIEW_HOSTS = [
  '.dzcdn.net',
  '.itunes.apple.com',
  '.scdn.co',
];
export const GAUNTLET_CLIP_FETCH_TIMEOUT_MS = 5000;
export const GAUNTLET_CLIP_PREFIX = 'gauntlet-clip:';
export const GAUNTLET_CLIP_TTL_SECONDS = 10 * 60;

/**
 * The clock on a round: long enough to hear the snippet again and type a
 * title, too short to go and look for the song.
 */
export const GAUNTLET_ROUND_MS = 30_000;
/**
 * The clock waits this long for the audio to load. Not for longer, or a player
 * who never says it loaded would have all the time they like.
 */
export const GAUNTLET_LOAD_WAIT_MS = 5000;
/** A guess sent in time may still be on its way when the time runs out. */
export const GAUNTLET_LATE_GUESS_GRACE_MS = 2000;
/** How many times a snippet can be played in its round, the first included. */
export const GAUNTLET_MAX_PLAYS = 3;
/**
 * When a round nobody came back to is closed for them. Well past the time to
 * answer, as a right answer given in time is still open while the next song is
 * looked for.
 */
export const GAUNTLET_ABANDONED_AFTER_MS = 90_000;
