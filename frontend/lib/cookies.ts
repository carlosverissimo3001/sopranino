/** Shared with the backend, which sets it. Renaming it signs everyone out. */
export const SESSION_COOKIE_NAME = 'unpaused_session';

/**
 * Set by the browser once it has finished a round. A cookie rather than
 * localStorage because the server draws the landing, and has to know which one.
 */
export const PLAYED_COOKIE_NAME = 'unpaused_played';
