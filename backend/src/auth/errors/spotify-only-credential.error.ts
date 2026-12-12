import { ConflictException } from '@nestjs/common';

/** Unlinking Spotify from an account that has no other way to sign in. */
export class SpotifyOnlyCredentialError extends ConflictException {
  constructor() {
    super(
      'Spotify is the only way into this account. Link Google first, then unlink Spotify.',
    );
  }
}
