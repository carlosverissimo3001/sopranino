import { Test } from '@nestjs/testing';
import { UnauthorizedException } from '@nestjs/common';
import { AvatarSource } from '@prisma/client';
import { RedisService } from '../../redis/redis.service';
import { AppLoggerService } from '../../logger/logger.service';
import { UserEntity } from '../entities/user.entity';
import { SpotifyOnlyCredentialError } from '../errors/spotify-only-credential.error';
import { UserRepository } from '../repositories/user.repository';
import { SessionService } from './session.service';
import { SpotifyAuthService } from './spotify-auth.service';
import {
  SpotifyUnlinkService,
  canUnlinkSpotify,
} from './spotify-unlink.service';

const USER_ID = 'user-1';
const SPOTIFY_ID = 'spotify-1';

const user = (overrides: Partial<UserEntity> = {}): UserEntity =>
  ({
    id: USER_ID,
    spotifyUserId: SPOTIFY_ID,
    displayName: 'Vinyl Chorus',
    avatarSource: AvatarSource.SPOTIFY,
    isTrusted: false,
    isAdmin: false,
    ...overrides,
  }) as UserEntity;

describe('canUnlinkSpotify', () => {
  it('needs Google or a password behind a verified address', () => {
    expect(canUnlinkSpotify({ googleUserId: 'g' })).toBe(true);
    expect(
      canUnlinkSpotify({ passwordHash: 'h', emailVerifiedAt: new Date() }),
    ).toBe(true);
    expect(canUnlinkSpotify({ passwordHash: 'h' })).toBe(false);
    expect(canUnlinkSpotify({})).toBe(false);
  });
});

describe('SpotifyUnlinkService', () => {
  let service: SpotifyUnlinkService;
  let sessions: {
    getSession: jest.Mock;
    dropSpotifyFromSessions: jest.Mock;
  };
  let users: { findById: jest.Mock; unlinkSpotify: jest.Mock };
  let spotifyAuth: { revokeTokens: jest.Mock };
  let redis: { delMatching: jest.Mock };

  beforeEach(async () => {
    sessions = {
      getSession: jest.fn().mockResolvedValue({ userId: USER_ID }),
      dropSpotifyFromSessions: jest.fn(),
    };
    users = { findById: jest.fn(), unlinkSpotify: jest.fn() };
    spotifyAuth = { revokeTokens: jest.fn() };
    redis = { delMatching: jest.fn() };

    const moduleRef = await Test.createTestingModule({
      providers: [
        SpotifyUnlinkService,
        { provide: SessionService, useValue: sessions },
        { provide: UserRepository, useValue: users },
        { provide: SpotifyAuthService, useValue: spotifyAuth },
        { provide: RedisService, useValue: redis },
        {
          provide: AppLoggerService,
          useValue: { child: () => ({ log: jest.fn(), warn: jest.fn() }) },
        },
      ],
    }).compile();
    service = moduleRef.get(SpotifyUnlinkService);
  });

  it('unlinks, and deletes the tokens, caches and session ids', async () => {
    users.findById.mockResolvedValue(user({ googleUserId: 'g' }));

    await service.unlink('session-1');

    expect(users.unlinkSpotify).toHaveBeenCalledWith(USER_ID, false);
    expect(spotifyAuth.revokeTokens).toHaveBeenCalledWith(SPOTIFY_ID);
    expect(redis.delMatching.mock.calls.map(([pattern]) => pattern)).toEqual([
      `playlists:${USER_ID}*`,
      `playlist_meta:${USER_ID}*`,
      `liked_meta:${USER_ID}*`,
      `playlist_tracks:${USER_ID}*`,
      `liked_tracks:${USER_ID}*`,
    ]);
    expect(sessions.dropSpotifyFromSessions).toHaveBeenCalledWith(USER_ID);
  });

  it('switches to an uploaded picture when there is one', async () => {
    users.findById.mockResolvedValue(
      user({ googleUserId: 'g', customAvatarUrl: 'https://img/me.png' }),
    );

    await service.unlink('session-1');

    expect(users.unlinkSpotify).toHaveBeenCalledWith(USER_ID, true);
  });

  it('refuses when Spotify is the only way in, and changes nothing', async () => {
    users.findById.mockResolvedValue(
      user({ email: 'a@b.c', passwordHash: 'h' }),
    );

    await expect(service.unlink('session-1')).rejects.toBeInstanceOf(
      SpotifyOnlyCredentialError,
    );
    expect(users.unlinkSpotify).not.toHaveBeenCalled();
    expect(spotifyAuth.revokeTokens).not.toHaveBeenCalled();
    expect(sessions.dropSpotifyFromSessions).not.toHaveBeenCalled();
  });

  it('is a no-op on an account already unlinked, bar tidying sessions', async () => {
    users.findById.mockResolvedValue(
      user({ spotifyUserId: undefined, googleUserId: 'g' }),
    );

    await service.unlink('session-1');

    expect(users.unlinkSpotify).not.toHaveBeenCalled();
    expect(sessions.dropSpotifyFromSessions).toHaveBeenCalledWith(USER_ID);
  });

  it('rejects a missing session', async () => {
    sessions.getSession.mockResolvedValue(null);

    await expect(service.unlink('session-1')).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });
});
