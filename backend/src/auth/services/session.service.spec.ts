import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { SessionService } from './session.service';
import { RedisService } from '../../redis/redis.service';
import { UserSessionDto } from '../dto/user-session.dto';

// ── Constants ────────────────────────────────────────────────────────

const USER_ID = 'user-1';

// ── Mocks ────────────────────────────────────────────────────────────

const mockRedisClient = {
  sadd: jest.fn(),
  srem: jest.fn(),
  smembers: jest.fn().mockResolvedValue([]),
  expire: jest.fn(),
};

const mockRedisService = {
  set: jest.fn(),
  get: jest.fn(),
  del: jest.fn(),
  exists: jest.fn(),
  ttl: jest.fn(),
  getClient: () => mockRedisClient,
};

const mockConfigService = { get: jest.fn().mockReturnValue(604800) };

// ── Tests ────────────────────────────────────────────────────────────

describe('SessionService', () => {
  let service: SessionService;

  beforeEach(async () => {
    jest.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SessionService,
        { provide: RedisService, useValue: mockRedisService },
        { provide: ConfigService, useValue: mockConfigService },
      ],
    }).compile();
    service = module.get<SessionService>(SessionService);
  });

  it('creates a session for a user with no Spotify link', async () => {
    const sessionId = await service.createSession({
      userId: USER_ID,
      displayName: 'Vinyl Chorus',
      isTrusted: false,
    });

    const written = mockRedisService.set.mock.calls.find(
      ([key]) => key === `session:${sessionId}`,
    );
    const session = JSON.parse(written[1] as string) as UserSessionDto;

    expect(session.userId).toBe(USER_ID);
    expect(session.spotifyUserId).toBeUndefined();
  });

  it('keys the reverse mapping on the user id, not the Spotify id', async () => {
    const sessionId = await service.createSession({
      userId: USER_ID,
      displayName: 'Vinyl Chorus',
      isTrusted: false,
      spotifyUserId: 'spotify-1',
    });

    expect(mockRedisService.set).toHaveBeenCalledWith(
      `user-session:${USER_ID}`,
      sessionId,
      604800,
    );
    expect(mockRedisService.set).not.toHaveBeenCalledWith(
      'user-session:spotify-1',
      expect.anything(),
      expect.anything(),
    );
  });

  it('rejects a session stored before the re-key', async () => {
    mockRedisService.get.mockResolvedValue(
      JSON.stringify({
        sessionId: 'session-1',
        spotifyUserId: 'spotify-1',
        displayName: 'Vinyl Chorus',
        isTrusted: false,
        createdAt: Date.now(),
      }),
    );

    await expect(service.getSession('session-1')).rejects.toThrow(
      'Session not found',
    );
  });

  it('looks a session up by user id', async () => {
    mockRedisService.get.mockResolvedValue('session-1');
    mockRedisService.exists.mockResolvedValue(true);

    await expect(service.getSessionIdByUserId(USER_ID)).resolves.toBe(
      'session-1',
    );
    expect(mockRedisService.get).toHaveBeenCalledWith(
      `user-session:${USER_ID}`,
    );
  });

  it('drops the Spotify id from every open session, keeping their TTLs', async () => {
    const stored = (id: string) =>
      JSON.stringify({
        sessionId: id,
        userId: USER_ID,
        spotifyUserId: 'spotify-1',
        googleUserId: 'google-1',
        displayName: 'Vinyl Chorus',
        isTrusted: false,
        createdAt: 1,
      });
    mockRedisClient.smembers.mockResolvedValueOnce(['s1', 's2', 'gone']);
    mockRedisService.get.mockImplementation((key: string) =>
      Promise.resolve(
        key === 'session:gone' ? null : stored(key.replace('session:', '')),
      ),
    );
    mockRedisService.ttl.mockResolvedValueOnce(120).mockResolvedValueOnce(-1);

    await service.dropSpotifyFromSessions(USER_ID);

    expect(mockRedisClient.smembers).toHaveBeenCalledWith(
      `user-sessions:${USER_ID}`,
    );
    expect(mockRedisService.set).toHaveBeenCalledTimes(2);
    const [[key1, json1, ttl1], [, json2, ttl2]] =
      mockRedisService.set.mock.calls;
    expect(key1).toBe('session:s1');
    expect(ttl1).toBe(120);
    expect(ttl2).toBe(604800);
    for (const json of [json1, json2]) {
      const session = JSON.parse(json) as UserSessionDto;
      expect(session.spotifyUserId).toBeUndefined();
      expect(session.googleUserId).toBe('google-1');
    }
  });
});
