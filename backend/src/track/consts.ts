export const PREVIEW_CACHE_PREFIX = 'preview:';
export const PREVIEW_CACHE_TTL_SECONDS = 7 * 24 * 60 * 60;
export const PREVIEW_NOT_FOUND_TTL_SECONDS = 24 * 60 * 60;
export const PREVIEW_NOT_FOUND = 'NOT_FOUND';

export const PREVIEW_LOOKUP_TIMEOUT_MS = 5000;

export const ITUNES_SEARCH_URL = 'https://itunes.apple.com/search';

/**
 * A signed Deezer link lasts 15 minutes. It is shared for as long as whoever
 * gets it still has this much of it left to play the round with.
 */
export const PREVIEW_LINK_PREFIX = 'preview-link:';
export const PREVIEW_LINK_MIN_LEFT_SECONDS = 8 * 60;

/**
 * An iTunes clip standing in for a Deezer one that gave no link. It is kept
 * for the 50 hours a date lasts between the first timezone and the last, so
 * the daily does not switch clips again the moment Deezer is back.
 */
export const PREVIEW_STAND_IN_PREFIX = 'preview-stand-in:';
export const PREVIEW_STAND_IN_TTL_SECONDS = 50 * 60 * 60;
