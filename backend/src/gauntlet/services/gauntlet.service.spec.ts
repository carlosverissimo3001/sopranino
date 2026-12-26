import { Test, TestingModule } from '@nestjs/testing';
import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import {
  GauntletDifficulty,
  GauntletEndReason,
  GauntletRunStatus,
  GauntletSource,
  TrackGroupType,
} from '@prisma/client';
import { StartRunDto } from '../dto/start-run.dto';
import type { PrismaClient } from '@prisma/client';
import {
  setBasePrismaClient,
  transactionStorage,
} from '@transaction/transaction.store';
import { GauntletService } from './gauntlet.service';
import { GauntletClipService } from './gauntlet-clip.service';
import { GauntletRunRepository } from '../repositories/gauntlet-run.repository';
import { AuthService } from '@auth/services/auth.service';
import { PlaylistService } from '../../playlist/services/playlist.service';
import { PoolService } from '../../pool/services/pool.service';
import { TrackGroupService } from '../../track-group/services/track-group.service';
import { TrackService } from '../../track/services/track.service';
import { AppLoggerService } from '../../logger/logger.service';

const SESSION_ID = 'session-1';
const ME = 'user-me';

const mockRepo = {
  findLeaderboardEntries: jest.fn(),
  findUserBestInPeriod: jest.fn(),
  countUsersWithHigherScore: jest.fn(),
};

const mockAuthService = { getUserBySessionId: jest.fn() };

const mockLogger = {
  child: () => ({ log: jest.fn(), warn: jest.fn(), error: jest.fn() }),
};

function entry(overrides: Record<string, unknown>) {
  return {
    userId: 'user-other',
    displayName: 'Neon Riff',
    avatarUrl: 'https://example.test/a.png',
    score: 10,
    showStatsToOthers: true,
    ...overrides,
  };
}

describe('GauntletService.getLeaderboard', () => {
  let service: GauntletService;

  beforeEach(async () => {
    jest.clearAllMocks();
    mockAuthService.getUserBySessionId.mockResolvedValue({ id: ME });
    mockRepo.findUserBestInPeriod.mockResolvedValue(null);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        GauntletService,
        { provide: GauntletRunRepository, useValue: mockRepo },
        { provide: AuthService, useValue: mockAuthService },
        { provide: PlaylistService, useValue: {} },
        { provide: PoolService, useValue: {} },
        { provide: TrackGroupService, useValue: {} },
        { provide: TrackService, useValue: {} },
        { provide: GauntletClipService, useValue: {} },
        { provide: AppLoggerService, useValue: mockLogger },
      ],
    }).compile();
    service = module.get(GauntletService);
  });

  it('names a player who has not hidden their stats', async () => {
    mockRepo.findLeaderboardEntries.mockResolvedValue([entry({})]);

    const { entries } = await service.getLeaderboard(
      SESSION_ID,
      'alltime',
      10,
      0,
      GauntletDifficulty.MEDIUM,
    );

    expect(entries[0]).toMatchObject({
      displayName: 'Neon Riff',
      userId: 'user-other',
      isHidden: false,
    });
  });

  // Public board: most people reading it are not signed in.
  it('serves the board to a visitor with no session', async () => {
    mockRepo.findLeaderboardEntries.mockResolvedValue([entry({})]);

    const { entries, userEntry } = await service.getLeaderboard(
      undefined,
      'alltime',
      10,
      0,
      GauntletDifficulty.MEDIUM,
    );

    expect(entries[0]).toMatchObject({ displayName: 'Neon Riff' });
    expect(userEntry).toBeUndefined();
    expect(mockRepo.findUserBestInPeriod).not.toHaveBeenCalled();
    expect(mockAuthService.getUserBySessionId).not.toHaveBeenCalled();
  });

  // A cookie outliving its session must not 401 a page that needs no identity.
  it('serves the board when the session presented has expired', async () => {
    mockAuthService.getUserBySessionId.mockRejectedValue(new Error('gone'));
    mockRepo.findLeaderboardEntries.mockResolvedValue([entry({})]);

    const { entries, userEntry } = await service.getLeaderboard(
      SESSION_ID,
      'alltime',
      10,
      0,
      GauntletDifficulty.MEDIUM,
    );

    expect(entries[0]).toMatchObject({ displayName: 'Neon Riff' });
    expect(userEntry).toBeUndefined();
  });

  // Anonymity does not depend on who is asking, or on anyone asking at all.
  it('keeps a hidden player hidden from a visitor with no session', async () => {
    mockRepo.findLeaderboardEntries.mockResolvedValue([
      entry({ showStatsToOthers: false }),
    ]);

    const { entries } = await service.getLeaderboard(
      undefined,
      'alltime',
      10,
      0,
      GauntletDifficulty.MEDIUM,
    );

    expect(entries[0]).toMatchObject({
      displayName: 'Anonymous',
      isHidden: true,
    });
    expect(entries[0].userId).not.toBe('user-other');
  });

  it('strips the name, avatar and id of a hidden player', async () => {
    mockRepo.findLeaderboardEntries.mockResolvedValue([
      entry({ showStatsToOthers: false }),
    ]);

    const { entries } = await service.getLeaderboard(
      SESSION_ID,
      'alltime',
      10,
      0,
      GauntletDifficulty.MEDIUM,
    );

    expect(entries[0]).toEqual({
      rank: 1,
      userId: 'hidden:1',
      displayName: 'Anonymous',
      isHidden: true,
      score: 10,
    });
  });

  it('keeps the hidden entry ranked in place', async () => {
    mockRepo.findLeaderboardEntries.mockResolvedValue([
      entry({ userId: 'a', score: 30 }),
      entry({ userId: 'b', score: 20, showStatsToOthers: false }),
      entry({ userId: 'c', score: 10 }),
    ]);

    const { entries } = await service.getLeaderboard(
      SESSION_ID,
      'alltime',
      10,
      0,
      GauntletDifficulty.MEDIUM,
    );

    expect(entries.map((e) => e.rank)).toEqual([1, 2, 3]);
    expect(entries[1].score).toBe(20);
  });

  it('still shows hidden players themselves by name', async () => {
    mockRepo.findLeaderboardEntries.mockResolvedValue([
      entry({ userId: ME, displayName: 'Carlos', showStatsToOthers: false }),
    ]);

    const { entries } = await service.getLeaderboard(
      SESSION_ID,
      'alltime',
      10,
      0,
      GauntletDifficulty.MEDIUM,
    );

    expect(entries[0]).toMatchObject({
      userId: ME,
      displayName: 'Carlos',
      isHidden: false,
    });
  });

  it('offsets the placeholder id so a later page cannot collide', async () => {
    mockRepo.findLeaderboardEntries.mockResolvedValue([
      entry({ showStatsToOthers: false }),
    ]);

    const { entries } = await service.getLeaderboard(
      SESSION_ID,
      'alltime',
      10,
      10,
      GauntletDifficulty.MEDIUM,
    );

    expect(entries[0].userId).toBe('hidden:11');
  });
});

const RUN_ID = 'run-1';
const PLAYLIST = 'playlist-a';
const GROUP = 'group-90s';

function startDto(overrides: Record<string, unknown> = {}) {
  return {
    source: GauntletSource.PLAYLIST,
    playlistId: PLAYLIST,
    difficulty: GauntletDifficulty.MEDIUM,
    ...overrides,
  } as StartRunDto;
}

function run(overrides: Record<string, unknown> = {}) {
  return {
    id: RUN_ID,
    userId: ME,
    score: 0,
    status: GauntletRunStatus.PLAYING,
    difficulty: GauntletDifficulty.MEDIUM,
    source: GauntletSource.PLAYLIST,
    sourceId: PLAYLIST,
    trackIds: [],
    roundToken: 'round-1',
    currentTrack: {
      id: 'track-1',
      name: 'Song',
      artistName: 'Artist',
      allArtists: ['Artist'],
    },
    createdAt: new Date(),
    ...overrides,
  };
}

const spotifyTrack = {
  id: 'track-2',
  name: 'Next',
  primaryArtist: 'Artist',
  allArtists: ['Artist'],
  albumName: 'Album',
  albumId: 'album-1',
  imageUrl: 'https://example.test/a.png',
  releaseYear: 2020,
  isrc: 'ISRC2',
};

describe('GauntletService and the source a run draws from', () => {
  let service: GauntletService;
  const repo = {
    create: jest.fn(),
    findActiveRun: jest.fn(),
    findById: jest.fn(),
    setCurrentTrack: jest.fn(),
    addRoundClock: jest.fn(),
    bringDeadlineForward: jest.fn(),
    endTimedOut: jest.fn(),
    endRun: jest.fn(),
    quitIfPlaying: jest.fn(),
    claimCorrectAndEnd: jest.fn(),
    claimCorrect: jest.fn(),
    claimEnd: jest.fn(),
    findPersonalBest: jest.fn(),
    findDailyBest: jest.fn(),
  };
  const playlistService = { getPlaylistFirstTracks: jest.fn() };
  const poolService = { pickTrack: jest.fn() };
  const trackGroupService = {
    findById: jest.fn(),
    // The real rule over the mocked lookup, so hidden sets stay hidden here too.
    requireVisible: jest.fn(
      async (id: string, user: never): Promise<unknown> => {
        const group: { type: TrackGroupType } =
          await trackGroupService.findById(id);
        if (!TrackGroupService.isListable(group.type, user)) {
          throw new NotFoundException(`No track group ${id}`);
        }
        return group;
      },
    ),
  };
  const trackService = {
    playableUrl: jest.fn(),
    getTrackWithPreview: jest.fn(),
    upsertTrack: jest.fn(),
    resolvePreview: jest.fn(),
    findMany: jest.fn(),
  };
  const clip = { contentType: 'audio/mpeg', audio: Buffer.from('clip') };
  const clipService = { getClip: jest.fn() };

  beforeEach(async () => {
    jest.clearAllMocks();
    clipService.getClip.mockImplementation(
      async (_id: string, _seconds: number, url: () => Promise<unknown>) =>
        (await url()) ? clip : null,
    );
    // @Transactional() reaches for the client the app sets at bootstrap.
    setBasePrismaClient({
      $transaction: (fn: (tx: unknown) => Promise<unknown>) => fn({}),
    } as unknown as PrismaClient);
    mockAuthService.getUserBySessionId.mockResolvedValue({
      id: ME,
      spotifyUserId: 'spotify-me',
    });
    repo.findActiveRun.mockResolvedValue(null);
    repo.create.mockImplementation((params) =>
      Promise.resolve(run({ ...params, id: RUN_ID })),
    );
    repo.setCurrentTrack.mockImplementation(() => Promise.resolve(run()));
    repo.claimCorrect.mockResolvedValue(run({ score: 1 }));
    // A guess that ends the run wins its claim unless a test says otherwise.
    repo.claimEnd.mockImplementation((id: string, reason: GauntletEndReason) =>
      repo.endRun(id, reason),
    );
    repo.claimCorrectAndEnd.mockImplementation(
      (id: string, reason: GauntletEndReason) => repo.endRun(id, reason),
    );
    repo.findPersonalBest.mockResolvedValue(0);
    repo.findDailyBest.mockResolvedValue(0);
    playlistService.getPlaylistFirstTracks.mockResolvedValue([spotifyTrack]);
    trackService.getTrackWithPreview.mockResolvedValue({
      previewUrl: 'https://example.test/p.mp3',
    });
    trackService.upsertTrack.mockResolvedValue(undefined);
    trackService.findMany.mockResolvedValue([]);
    trackService.resolvePreview.mockResolvedValue('https://example.test/p.mp3');
    poolService.pickTrack.mockResolvedValue({
      id: 'pool-track-1',
      name: 'Pool Song',
      artistName: 'Artist',
    });
    trackGroupService.findById.mockResolvedValue({
      id: GROUP,
      type: TrackGroupType.DECADE,
    });

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        GauntletService,
        { provide: GauntletRunRepository, useValue: repo },
        { provide: AuthService, useValue: mockAuthService },
        { provide: PlaylistService, useValue: playlistService },
        { provide: PoolService, useValue: poolService },
        { provide: TrackGroupService, useValue: trackGroupService },
        { provide: TrackService, useValue: trackService },
        { provide: GauntletClipService, useValue: clipService },
        { provide: AppLoggerService, useValue: mockLogger },
      ],
    }).compile();
    service = module.get(GauntletService);
  });

  it('resumes the run when the same source is asked for again', async () => {
    repo.findActiveRun.mockResolvedValue(
      run({ roundDeadlineAt: new Date(Date.now() + 10_000) }),
    );
    trackService.playableUrl.mockResolvedValue('https://example.test/p.mp3');

    const state = await service.startRun(SESSION_ID, startDto());

    expect(state.runId).toBe(RUN_ID);
    expect(repo.create).not.toHaveBeenCalled();
    expect(repo.endRun).not.toHaveBeenCalled();
  });

  // The reported bug: play Liked Songs, go home, pick another playlist, and
  // the old run came back with the old song.
  it('does not hand back a run on a source the player has left', async () => {
    repo.findActiveRun.mockResolvedValue(
      run({ sourceId: 'playlist-they-left' }),
    );
    trackService.playableUrl.mockResolvedValue('https://example.test/p.mp3');
    repo.endRun.mockResolvedValue(run({ status: GauntletRunStatus.ENDED }));

    await service.startRun(
      SESSION_ID,
      startDto({ playlistId: 'playlist-now' }),
    );

    expect(repo.create).toHaveBeenCalledWith(
      expect.objectContaining({ sourceId: 'playlist-now' }),
    );
  });

  it('closes the abandoned run rather than leaving it open forever', async () => {
    repo.findActiveRun.mockResolvedValue(
      run({ sourceId: 'playlist-they-left' }),
    );
    repo.endRun.mockResolvedValue(run({ status: GauntletRunStatus.ENDED }));

    await service.startRun(
      SESSION_ID,
      startDto({ playlistId: 'playlist-now' }),
    );

    expect(repo.quitIfPlaying).toHaveBeenCalledWith(RUN_ID);
  });

  it('keeps the run they had when no song can be found for a new one', async () => {
    repo.findActiveRun.mockResolvedValue(
      run({ sourceId: 'playlist-1', currentTrackId: 'track-1' }),
    );
    trackService.resolvePreview.mockResolvedValue(null);

    await expect(
      service.startRun(SESSION_ID, {
        source: GauntletSource.CURATED,
        difficulty: GauntletDifficulty.MEDIUM,
      }),
    ).rejects.toThrow('No tracks with preview audio');

    expect(repo.quitIfPlaying).not.toHaveBeenCalled();
    expect(repo.create).not.toHaveBeenCalled();
  });

  // Ten starts waiting on a slow Deezer once held every connection there was.
  it('holds no transaction while it looks for a song', async () => {
    const inTransaction: boolean[] = [];
    trackService.resolvePreview.mockImplementation(() => {
      inTransaction.push(!!transactionStorage.getStore()?.tx);
      return Promise.resolve('https://example.test/p.mp3');
    });

    await service.startRun(SESSION_ID, {
      source: GauntletSource.CURATED,
      difficulty: GauntletDifficulty.MEDIUM,
    });
    repo.findById.mockResolvedValue(run({ source: GauntletSource.CURATED }));
    await service.submitGuess(SESSION_ID, RUN_ID, { trackId: 'track-1' });

    expect(inTransaction).toEqual([false, false]);
  });

  it('does not resume a playlist run when the pool was asked for', async () => {
    repo.findActiveRun.mockResolvedValue(run());
    trackService.playableUrl.mockResolvedValue('https://example.test/p.mp3');
    repo.endRun.mockResolvedValue(run({ status: GauntletRunStatus.ENDED }));

    await service.startRun(
      SESSION_ID,
      startDto({ source: GauntletSource.CURATED, playlistId: undefined }),
    );

    expect(repo.create).toHaveBeenCalledWith(
      expect.objectContaining({
        source: GauntletSource.CURATED,
        sourceId: null,
      }),
    );
  });

  it('records what the run was started against', async () => {
    await service.startRun(SESSION_ID, startDto());

    expect(repo.create).toHaveBeenCalledWith(
      expect.objectContaining({
        source: GauntletSource.PLAYLIST,
        sourceId: PLAYLIST,
      }),
    );
  });

  it('starts a curated run for a player with no Spotify account', async () => {
    mockAuthService.getUserBySessionId.mockResolvedValue({
      id: ME,
      spotifyUserId: null,
    });

    await service.startRun(
      SESSION_ID,
      startDto({
        source: GauntletSource.CURATED,
        playlistId: undefined,
        trackGroupId: GROUP,
      }),
    );

    expect(repo.create).toHaveBeenCalledWith(
      expect.objectContaining({
        source: GauntletSource.CURATED,
        sourceId: GROUP,
      }),
    );
    expect(poolService.pickTrack).toHaveBeenCalled();
  });

  it('records a whole-pool run with no id to narrow it', async () => {
    await service.startRun(
      SESSION_ID,
      startDto({ source: GauntletSource.CURATED, playlistId: undefined }),
    );

    expect(repo.create).toHaveBeenCalledWith(
      expect.objectContaining({
        source: GauntletSource.CURATED,
        sourceId: null,
      }),
    );
  });

  it('refuses a playlist run from a player who never linked Spotify', async () => {
    mockAuthService.getUserBySessionId.mockResolvedValue({
      id: ME,
      spotifyUserId: null,
    });

    await expect(service.startRun(SESSION_ID, startDto())).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('hides a group this player is not meant to have, rather than refusing it', async () => {
    mockAuthService.getUserBySessionId.mockResolvedValue({
      id: ME,
      spotifyUserId: 'spotify-me',
      isTrusted: false,
    });
    trackGroupService.findById.mockResolvedValue({
      id: GROUP,
      type: TrackGroupType.SPECIAL,
    });

    await expect(
      service.startRun(
        SESSION_ID,
        startDto({
          source: GauntletSource.CURATED,
          playlistId: undefined,
          trackGroupId: GROUP,
        }),
      ),
    ).rejects.toThrow(NotFoundException);
  });

  // Played like any set, ranked like none: the leaderboard only reads CURATED.
  it('keeps a run on an imported set off the leaderboard', async () => {
    trackGroupService.requireVisible.mockResolvedValueOnce({
      id: GROUP,
      type: TrackGroupType.IMPORTED,
    });

    await service.startRun(
      SESSION_ID,
      startDto({
        source: GauntletSource.CURATED,
        playlistId: undefined,
        trackGroupId: GROUP,
      }),
    );

    expect(repo.create).toHaveBeenCalledWith(
      expect.objectContaining({
        source: GauntletSource.IMPORTED,
        sourceId: GROUP,
      }),
    );
  });

  it('draws an imported run from its set', async () => {
    repo.findById.mockResolvedValue(
      run({ source: GauntletSource.IMPORTED, sourceId: GROUP }),
    );

    await service.submitGuess(SESSION_ID, RUN_ID, { trackId: 'track-1' });

    expect(poolService.pickTrack).toHaveBeenCalledWith(
      expect.arrayContaining([]),
      GROUP,
    );
  });

  it('draws a curated run from the pool, never from a playlist', async () => {
    repo.findById.mockResolvedValue(
      run({ source: GauntletSource.CURATED, sourceId: GROUP }),
    );

    await service.submitGuess(SESSION_ID, RUN_ID, { trackId: 'track-1' });

    expect(poolService.pickTrack).toHaveBeenCalledWith(
      expect.arrayContaining([]),
      GROUP,
    );
    expect(playlistService.getPlaylistFirstTracks).not.toHaveBeenCalled();
  });

  it('draws the next track from the run, not from the request', async () => {
    repo.findById.mockResolvedValue(
      run({ sourceId: 'playlist-the-run-began-on' }),
    );

    await service.submitGuess(SESSION_ID, RUN_ID, { trackId: 'track-1' });

    expect(playlistService.getPlaylistFirstTracks).toHaveBeenCalledWith(
      SESSION_ID,
      'playlist-the-run-began-on',
    );
  });

  it('scores a song once when the right answer is sent twice at once', async () => {
    repo.findById.mockResolvedValue(run({ sourceId: 'playlist-1' }));
    // The other copy claimed the song first.
    repo.claimCorrect.mockResolvedValue(null);

    await expect(
      service.submitGuess(SESSION_ID, RUN_ID, { trackId: 'track-1' }),
    ).rejects.toThrow(ConflictException);
  });

  it('claims the song against the run as the guess read it', async () => {
    repo.findById.mockResolvedValue(run({ sourceId: 'playlist-1', score: 4 }));

    await service.submitGuess(SESSION_ID, RUN_ID, { trackId: 'track-1' });

    expect(repo.claimCorrect).toHaveBeenCalledWith(
      RUN_ID,
      expect.objectContaining({ score: 4 }),
      expect.anything(),
    );
  });

  // Claimed first, the run would sit on an answered song while Deezer is asked
  // for the next, and a second guess in that time would score it again.
  it('finds the next song before it claims the point, and moves on in the same write', async () => {
    repo.findById.mockResolvedValue(
      run({ source: GauntletSource.CURATED, trackIds: ['track-1'] }),
    );
    trackService.resolvePreview.mockImplementation(() => {
      expect(repo.claimCorrect).not.toHaveBeenCalled();
      return Promise.resolve('https://example.test/p.mp3');
    });

    await service.submitGuess(SESSION_ID, RUN_ID, { trackId: 'track-1' });

    expect(repo.claimCorrect).toHaveBeenCalledWith(RUN_ID, expect.anything(), {
      trackId: 'pool-track-1',
      trackIds: ['track-1', 'pool-track-1'],
      roundToken: expect.any(String),
      roundDeadlineAt: expect.any(Date),
    });
  });

  it('ends a run whose source was never recorded rather than guessing at one', async () => {
    repo.findById.mockResolvedValue(run({ sourceId: null }));
    repo.endRun.mockResolvedValue(
      run({ status: GauntletRunStatus.ENDED, score: 1 }),
    );

    const result = await service.submitGuess(SESSION_ID, RUN_ID, {
      trackId: 'track-1',
    });

    expect(result.runOver).toBe(true);
    expect(playlistService.getPlaylistFirstTracks).not.toHaveBeenCalled();
  });

  describe('what a player is told of a song before they answer', () => {
    const PREVIEW = 'https://cdnt-preview.dzcdn.net/secret.mp3';
    const answer = {
      id: 'track-1',
      name: 'Secret Song',
      artistName: 'Secret Artist',
      allArtists: ['Secret Artist'],
      albumImageUrl: 'https://example.test/secret.png',
      previewUrl: PREVIEW,
    };
    const CLIP_URL = `/api/gauntlet/${RUN_ID}/rounds/round-1/clip`;

    beforeEach(() => {
      trackService.playableUrl.mockResolvedValue(PREVIEW);
      trackService.resolvePreview.mockResolvedValue(PREVIEW);
      trackService.getTrackWithPreview.mockResolvedValue(answer);
      repo.setCurrentTrack.mockResolvedValue(run({ currentTrack: answer }));
    });

    it('starts a run with a link that does not say which song it is', async () => {
      const state = await service.startRun(SESSION_ID, startDto());

      expect(state.previewUrl).toBe(CLIP_URL);
      expect(JSON.stringify(state)).not.toMatch(/secret|track-/i);
    });

    it('resumes, reads and moves on without naming the song either', async () => {
      repo.findActiveRun.mockResolvedValue(run({ currentTrack: answer }));
      repo.findById.mockResolvedValue(run({ currentTrack: answer }));
      repo.claimCorrect.mockResolvedValue(
        run({ score: 1, roundToken: 'round-2', currentTrack: answer }),
      );

      const resumed = await service.startRun(SESSION_ID, startDto());
      const read = await service.getRunState(SESSION_ID, RUN_ID);
      const { nextPreviewUrl } = await service.submitGuess(SESSION_ID, RUN_ID, {
        trackId: 'track-1',
      });

      expect(JSON.stringify([resumed, read])).not.toMatch(/secret|track-/i);
      expect(nextPreviewUrl).toBe(
        `/api/gauntlet/${RUN_ID}/rounds/round-2/clip`,
      );
    });

    it('gives every round a token of its own', async () => {
      await service.startRun(SESSION_ID, startDto());
      await service.startRun(SESSION_ID, startDto());

      const [first, second] = repo.setCurrentTrack.mock.calls;
      expect(first[2].roundToken).not.toBe(second[2].roundToken);
    });

    it('passes over a song whose clip cannot be cut', async () => {
      const curated = { source: GauntletSource.CURATED, playlistId: undefined };
      poolService.pickTrack
        .mockResolvedValueOnce({ id: 'no-audio' })
        .mockResolvedValueOnce({ id: 'plays' });
      clipService.getClip.mockResolvedValueOnce(null);

      await service.startRun(SESSION_ID, startDto(curated));

      expect(repo.setCurrentTrack).toHaveBeenCalledWith(
        RUN_ID,
        'plays',
        expect.anything(),
      );
    });

    it('plays the clip to the player whose round it is, at its length', async () => {
      repo.findById.mockResolvedValue(run({ currentTrack: answer }));

      const played = await service.getRoundClip(SESSION_ID, RUN_ID, 'round-1');

      expect(played).toBe(clip);
      expect(clipService.getClip).toHaveBeenCalledWith(
        'track-1',
        4,
        expect.any(Function),
      );
    });

    it.each([
      ['another player', { userId: 'somebody-else' }],
      ['a round that is over', { roundToken: 'round-2' }],
      ['a run that is over', { status: GauntletRunStatus.ENDED }],
    ])('does not play the clip to %s', async (_who, overrides) => {
      repo.findById.mockResolvedValue(run(overrides));

      await expect(
        service.getRoundClip(SESSION_ID, RUN_ID, 'round-1'),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('the clock on a round', () => {
    const NOW = new Date('2026-12-26T12:00:00Z');
    const inMs = (ms: number) => new Date(NOW.getTime() + ms);

    beforeEach(() => {
      jest.useFakeTimers({ now: NOW });
      trackService.playableUrl.mockResolvedValue('https://example.test/p.mp3');
      repo.endRun.mockResolvedValue(run({ status: GauntletRunStatus.ENDED }));
      repo.setCurrentTrack.mockImplementation((_id, _track, round) =>
        Promise.resolve(run(round)),
      );
    });
    afterEach(() => jest.useRealTimers());

    it('gives a new round its whole time, once the audio has loaded', async () => {
      const { round } = await service.startRun(SESSION_ID, startDto());

      expect(round).toEqual({
        token: expect.any(String),
        msLeft: 30_000,
        loadMsLeft: 5000,
        totalMs: 30_000,
        maxPlays: 3,
      });
    });

    it('starts the clock when the player says the audio is there', async () => {
      repo.findById.mockResolvedValue(run({ roundDeadlineAt: inMs(34_000) }));

      await service.startClock(SESSION_ID, RUN_ID, 'round-1');

      expect(repo.bringDeadlineForward).toHaveBeenCalledWith(RUN_ID, {
        roundToken: 'round-1',
        roundDeadlineAt: inMs(30_000),
      });
    });

    it("starts nobody else's clock", async () => {
      repo.findById.mockResolvedValue(run({ userId: 'somebody-else' }));

      await expect(
        service.startClock(SESSION_ID, RUN_ID, 'round-1'),
      ).rejects.toThrow(NotFoundException);
    });

    it('resumes a round with the time it had left', async () => {
      repo.findActiveRun.mockResolvedValue(
        run({ roundDeadlineAt: inMs(12_000) }),
      );

      const { round } = await service.startRun(SESSION_ID, startDto());

      expect(round).toMatchObject({ msLeft: 12_000, loadMsLeft: 0 });
      expect(repo.addRoundClock).not.toHaveBeenCalled();
    });

    it('starts afresh when the time ran out while the player was away', async () => {
      repo.findActiveRun.mockResolvedValue(run({ roundDeadlineAt: inMs(-1) }));

      await service.startRun(SESSION_ID, startDto());

      expect(repo.endTimedOut).toHaveBeenCalledWith(NOW, RUN_ID);
      expect(repo.create).toHaveBeenCalled();
    });

    it('puts a clock on a run from before there was one', async () => {
      repo.findActiveRun.mockResolvedValue(run({ roundToken: undefined }));
      repo.addRoundClock.mockImplementation((_id, round) =>
        Promise.resolve(run(round)),
      );

      const state = await service.startRun(SESSION_ID, startDto());

      expect(state.runId).toBe(RUN_ID);
      expect(state.round?.msLeft).toBe(30_000);
      expect(state.previewUrl).toContain(state.round?.token);
    });

    it('takes a right answer that comes too late for a skip', async () => {
      const deadline = inMs(-2001);
      repo.findById.mockResolvedValue(run({ roundDeadlineAt: deadline }));
      repo.claimEnd.mockResolvedValue(run({ status: GauntletRunStatus.ENDED }));

      const result = await service.submitGuess(SESSION_ID, RUN_ID, {
        trackId: 'track-1',
      });

      expect(result).toMatchObject({
        correct: false,
        runOver: true,
        timedOut: true,
      });
      expect(repo.claimEnd).toHaveBeenCalledWith(
        RUN_ID,
        GauntletEndReason.SKIP,
        expect.anything(),
        deadline,
      );
      expect(repo.claimCorrect).not.toHaveBeenCalled();
    });

    it.each([
      ['was on its way when the time ran out', inMs(-1900)],
      ['belongs to a run from before the clock', undefined],
    ])('counts an answer that %s', async (_which, roundDeadlineAt) => {
      repo.findById.mockResolvedValue(run({ roundDeadlineAt }));

      const result = await service.submitGuess(SESSION_ID, RUN_ID, {
        trackId: 'track-1',
      });

      expect(result.correct).toBe(true);
    });

    // Its clock runs out on a song the first tab has already moved past.
    it('does not let a second tab end the round after its own', async () => {
      repo.findById.mockResolvedValue(run({ roundToken: 'round-2' }));

      await expect(
        service.submitGuess(SESSION_ID, RUN_ID, {
          skip: true,
          round: 'round-1',
        }),
      ).rejects.toThrow(ConflictException);
      expect(repo.claimEnd).not.toHaveBeenCalled();
    });

    it('ends the runs whose page was closed, a while after their time', async () => {
      await service.endAbandonedRuns();

      expect(repo.endTimedOut).toHaveBeenCalledWith(inMs(-90_000));
    });
  });

  describe('the songs a finished run hands back', () => {
    const song = (id: string) => ({
      id,
      name: `Song ${id}`,
      artistName: 'Artist',
      albumImageUrl: `https://example.test/${id}.png`,
    });

    beforeEach(() => {
      repo.endRun.mockResolvedValue(
        run({ status: GauntletRunStatus.ENDED, score: 3 }),
      );
      // Out of order, as a database returns them.
      trackService.findMany.mockResolvedValue([
        song('t3'),
        song('t1'),
        song('t4'),
        song('t2'),
      ]);
    });

    // A long run once showed only the last six on its game-over screen.
    it('lists every song guessed right, oldest first, without the one missed', async () => {
      repo.findById.mockResolvedValue(
        run({ trackIds: ['t1', 't2', 't3', 't4'], currentTrackId: 't4' }),
      );

      const result = await service.submitGuess(SESSION_ID, RUN_ID, {
        skip: true,
      });

      expect(result.guessedTracks?.map((t) => t.name)).toEqual([
        'Song t1',
        'Song t2',
        'Song t3',
      ]);
      expect(result.guessedTracks?.[0].albumArt).toBe(
        'https://example.test/t1.png',
      );
    });

    it('counts the last song when the run ends for want of another', async () => {
      repo.findById.mockResolvedValue(
        run({
          sourceId: null,
          trackIds: ['t1', 't2', 't3', 't4'],
          currentTrackId: 't4',
          currentTrack: { ...song('t4'), allArtists: ['Artist'] },
        }),
      );

      const result = await service.submitGuess(SESSION_ID, RUN_ID, {
        trackId: 't4',
      });

      expect(result.correct).toBe(true);
      expect(result.guessedTracks).toHaveLength(4);
    });

    it('sends no list while the run goes on', async () => {
      repo.findById.mockResolvedValue(run({ trackIds: ['track-1'] }));
      playlistService.getPlaylistFirstTracks.mockResolvedValue([spotifyTrack]);

      const result = await service.submitGuess(SESSION_ID, RUN_ID, {
        trackId: 'track-1',
      });

      expect(result.runOver).toBe(false);
      expect(result.guessedTracks).toBeUndefined();
    });
  });
});
