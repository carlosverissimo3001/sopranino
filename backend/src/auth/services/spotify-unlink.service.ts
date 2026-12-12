import { Injectable, UnauthorizedException } from '@nestjs/common';
import { RedisService } from '../../redis/redis.service';
import { AppLoggerService } from '../../logger/logger.service';
import {
  LIKED_META_CACHE_PREFIX,
  LIKED_TRACKS_CACHE_PREFIX,
  PLAYLIST_CACHE_PREFIX,
  PLAYLIST_META_CACHE_PREFIX,
  PLAYLIST_TRACKS_CACHE_PREFIX,
} from '../../consts';
import { UserEntity } from '../entities/user.entity';
import { SpotifyOnlyCredentialError } from '../errors/spotify-only-credential.error';
import { UserRepository } from '../repositories/user.repository';
import { SessionService } from './session.service';
import { SpotifyAuthService } from './spotify-auth.service';

/** Every per-player cache of Spotify library data, keyed by our user id. */
const LIBRARY_CACHE_PREFIXES = [
  PLAYLIST_CACHE_PREFIX,
  PLAYLIST_META_CACHE_PREFIX,
  LIKED_META_CACHE_PREFIX,
  PLAYLIST_TRACKS_CACHE_PREFIX,
  LIKED_TRACKS_CACHE_PREFIX,
];

/**
 * Whether an account still has a way in once Spotify is gone. A password only
 * counts behind a verified address, the same bar a password sign-up has to
 * clear before it is an account at all.
 */
export function canUnlinkSpotify(
  user: Pick<UserEntity, 'googleUserId' | 'passwordHash' | 'emailVerifiedAt'>,
): boolean {
  return !!user.googleUserId || (!!user.passwordHash && !!user.emailVerifiedAt);
}

/**
 * Disconnecting Spotify. Spotify's Developer Terms (V.8) ask for a working
 * disconnect and for the data it gave us to be gone within five days; this
 * removes it at once rather than on a schedule.
 */
@Injectable()
export class SpotifyUnlinkService {
  private readonly logger: AppLoggerService;

  constructor(
    private readonly sessionService: SessionService,
    private readonly userRepository: UserRepository,
    private readonly spotifyAuth: SpotifyAuthService,
    private readonly redis: RedisService,
    appLogger: AppLoggerService,
  ) {
    this.logger = appLogger.child(SpotifyUnlinkService.name);
  }

  async unlink(sessionId: string): Promise<void> {
    const session = await this.sessionService.getSession(sessionId);
    if (!session) {
      throw new UnauthorizedException('Session expired');
    }
    const user = await this.userRepository.findById(session.userId);
    if (!user) {
      throw new UnauthorizedException('User not found');
    }

    const spotifyUserId = user.spotifyUserId;
    if (!spotifyUserId) {
      // Already gone, perhaps from another tab. Still tidy this browser's
      // session, which may predate that.
      await this.sessionService.dropSpotifyFromSessions(user.id);
      return;
    }
    if (!canUnlinkSpotify(user)) {
      throw new SpotifyOnlyCredentialError();
    }

    await this.userRepository.unlinkSpotify(user.id, !!user.customAvatarUrl);
    await this.spotifyAuth.revokeTokens(spotifyUserId);
    await Promise.all(
      LIBRARY_CACHE_PREFIXES.map((prefix) =>
        this.redis.delMatching(`${prefix}${user.id}*`),
      ),
    );
    await this.sessionService.dropSpotifyFromSessions(user.id);

    this.logger.log(`Unlinked Spotify from user ${user.id}`);
  }
}
