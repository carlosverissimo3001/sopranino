import { SpotifyNotAllowlistedError } from '../errors/spotify-not-allowlisted.error';
import {
  AUTH_FAILED,
  SPOTIFY_INVITE_ONLY,
  callbackErrorCode,
  GOOGLE_IN_USE,
  SPOTIFY_IN_USE,
  SPOTIFY_NOT_LINKED,
  getClearCookieOptions,
  getCookieOptions,
} from './http-helpers';
import { GoogleAccountInUseError } from '../errors/google-account-in-use.error';
import { SpotifyAccountInUseError } from '../errors/spotify-account-in-use.error';
import { SpotifyNotLinkedError } from '../errors/spotify-not-linked.error';

describe('cookie options', () => {
  const env = process.env.COOKIE_DOMAIN;

  afterEach(() => {
    if (env === undefined) {
      delete process.env.COOKIE_DOMAIN;
    } else {
      process.env.COOKIE_DOMAIN = env;
    }
  });

  // localhost and 127.0.0.1 are separate hosts with no shared parent.
  it('leaves the cookie host-only when no domain is configured', () => {
    delete process.env.COOKIE_DOMAIN;

    expect(getCookieOptions({ sessionMaxAge: 60 }).domain).toBeUndefined();
  });

  it('scopes the cookie to the configured parent domain', () => {
    process.env.COOKIE_DOMAIN = '.sopranino.app';

    expect(getCookieOptions({ sessionMaxAge: 60 }).domain).toBe(
      '.sopranino.app',
    );
  });

  // Disagree here and signing out leaves the session cookie in place.
  it('clears with the same domain it sets', () => {
    process.env.COOKIE_DOMAIN = '.sopranino.app';

    expect(getClearCookieOptions().domain).toBe(
      getCookieOptions({ sessionMaxAge: 60 }).domain,
    );
  });

  it('clears host-only when it sets host-only', () => {
    delete process.env.COOKIE_DOMAIN;

    expect(getClearCookieOptions().domain).toBeUndefined();
  });

  // Express would take an empty string literally.
  it('treats an empty domain as unset', () => {
    process.env.COOKIE_DOMAIN = '';

    expect(getCookieOptions({ sessionMaxAge: 60 }).domain).toBeUndefined();
  });
});

describe('callbackErrorCode', () => {
  it('names the allowlist refusal, so the player is told why', () => {
    expect(callbackErrorCode(new SpotifyNotAllowlistedError())).toBe(
      SPOTIFY_INVITE_ONLY,
    );
  });

  it('names a Google account that belongs to someone else', () => {
    expect(callbackErrorCode(new GoogleAccountInUseError())).toBe(
      GOOGLE_IN_USE,
    );
  });

  it('names a Spotify account that belongs to someone else', () => {
    expect(callbackErrorCode(new SpotifyAccountInUseError())).toBe(
      SPOTIFY_IN_USE,
    );
  });

  it('names a Spotify sign-in that has to be a link instead', () => {
    expect(callbackErrorCode(new SpotifyNotLinkedError())).toBe(
      SPOTIFY_NOT_LINKED,
    );
  });

  it('keeps every other failure generic', () => {
    expect(callbackErrorCode(new Error('token exchange failed'))).toBe(
      AUTH_FAILED,
    );
  });
});
