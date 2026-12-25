import { CookieOptions } from 'express';
import { SpotifyNotAllowlistedError } from '../errors/spotify-not-allowlisted.error';
import { GoogleAccountInUseError } from '../errors/google-account-in-use.error';
import { SpotifyAccountInUseError } from '../errors/spotify-account-in-use.error';
import { SpotifyNotLinkedError } from '../errors/spotify-not-linked.error';

export interface SessionCookieConfig {
  sessionMaxAge: number;
  sameSiteOverride?: 'lax' | 'none' | 'strict';
}

/** Both helpers read this: a cookie only clears when the domain matches. */
function cookieDomain(): string | undefined {
  return process.env.COOKIE_DOMAIN || undefined;
}

/**
 * Generate cookie options for session management
 * @param config - Configuration for session cookies
 * @returns Cookie options for Express response
 */
export function getCookieOptions(config: SessionCookieConfig): CookieOptions {
  const isProd = process.env.NODE_ENV === 'production';
  return {
    httpOnly: true,
    secure: isProd,
    sameSite: config.sameSiteOverride ?? 'lax',
    maxAge: config.sessionMaxAge * 1000,
    path: '/',
    domain: cookieDomain(),
  };
}

export function getClearCookieOptions(): CookieOptions {
  const isProd = process.env.NODE_ENV === 'production';
  return {
    httpOnly: true,
    secure: isProd,
    sameSite: 'lax',
    path: '/',
    domain: cookieDomain(),
  };
}

/**
 * Build error redirect URL for OAuth failures
 * @param frontendUrl - Base frontend URL
 * @param error - Error code or message
 * @returns Complete redirect URL with error parameter
 */
/** The error codes the frontend knows how to explain. */
export const AUTH_FAILED = 'auth_failed';
export const SPOTIFY_INVITE_ONLY = 'spotify_invite_only';
export const GOOGLE_IN_USE = 'google_in_use';
export const SPOTIFY_IN_USE = 'spotify_in_use';
export const SPOTIFY_NOT_LINKED = 'spotify_not_linked';

export function callbackErrorCode(err: unknown): string {
  if (err instanceof SpotifyNotAllowlistedError) return SPOTIFY_INVITE_ONLY;
  if (err instanceof GoogleAccountInUseError) return GOOGLE_IN_USE;
  if (err instanceof SpotifyAccountInUseError) return SPOTIFY_IN_USE;
  if (err instanceof SpotifyNotLinkedError) return SPOTIFY_NOT_LINKED;
  return AUTH_FAILED;
}

export function buildErrorRedirect(frontendUrl: string, error: string): string {
  return `${frontendUrl}?error=${encodeURIComponent(error)}`;
}
