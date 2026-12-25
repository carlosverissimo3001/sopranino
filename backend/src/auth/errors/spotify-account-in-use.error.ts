import { ConflictException } from '@nestjs/common';

/** Linking a Spotify account that already signs in to a different account. */
export class SpotifyAccountInUseError extends ConflictException {
  constructor() {
    super('This Spotify account is already linked to another account');
  }
}
