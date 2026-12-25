export const DEEZER_API = 'https://api.deezer.com';

/** The code Deezer puts in a 200 when it is throttling us. */
export const DEEZER_QUOTA_ERROR = 4;

/** Deezer allows 50 requests in any 5 seconds from one address. */
export const DEEZER_WINDOW_MS = 5_000;
export const DEEZER_WINDOW_LIMIT = 45;
/** Imports and chart refreshes stop here, so they never use up a player's share. */
export const DEEZER_BACKGROUND_LIMIT = 20;
export const DEEZER_CALLS_KEY = 'deezer:calls';

/** How long a call may queue for its turn before it is given up on. */
export const DEEZER_MAX_WAIT_MS = 2_000;
export const DEEZER_BACKGROUND_MAX_WAIT_MS = 15_000;

/** After this many failures in a row Deezer is left alone for a moment. */
export const DEEZER_FAILURES_TO_PAUSE = 5;
export const DEEZER_PAUSE_MS = 10_000;
