import { ConflictException } from '@nestjs/common';

/**
 * Signing in with a Spotify account nobody here has, while signed in to an
 * account without Spotify. It is either the player meaning to link it or
 * somebody else at the same browser, and only they can say which.
 */
export class SpotifyNotLinkedError extends ConflictException {
  constructor() {
    super('Link this Spotify account from the profile, or sign out first');
  }
}
