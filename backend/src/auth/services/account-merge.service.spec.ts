import { Test, TestingModule } from '@nestjs/testing';
import { GameMode, GameStatus } from '@prisma/client';
import { AccountMergeService } from './account-merge.service';
import { PrismaService } from '@prisma/prisma.service';
import { UserPreferencesRepository } from '../../user-preferences/repositories/user-preferences.repository';

jest.mock('@transaction/transaction.store', () => ({
  ...jest.requireActual('@transaction/transaction.store'),
  getBasePrismaClient: () => ({
    $transaction: (fn: (tx: unknown) => Promise<unknown>) => fn({}),
  }),
}));

// ── Constants ────────────────────────────────────────────────────────

const SOURCE = 'guest-user';
const SURVIVOR = 'spotify-user';

// ── Factories ────────────────────────────────────────────────────────

function makeStats(userId: string, overrides = {}) {
  return {
    userId,
    mode: GameMode.DAILY,
    currentStreak: 1,
    bestStreak: 1,
    totalGames: 1,
    totalWins: 1,
    roundDistribution: [1, 0, 0, 0, 0, 0, 0],
    lastWinDate: new Date('2026-01-01'),
    ...overrides,
  };
}

// ── Mocks ────────────────────────────────────────────────────────────

const mockPrismaService = {
  user: { findUniqueOrThrow: jest.fn(), update: jest.fn(), delete: jest.fn() },
  stats: {
    findMany: jest.fn(),
    findUniqueOrThrow: jest.fn(),
    update: jest.fn(),
    create: jest.fn(),
    deleteMany: jest.fn(),
  },
  gameSession: {
    findMany: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn(),
  },
  gauntletRun: { updateMany: jest.fn() },
  multiplayerRoom: { findMany: jest.fn(), updateMany: jest.fn() },
  roomPlayer: { findMany: jest.fn(), update: jest.fn(), delete: jest.fn() },
  trackGroupMember: { findMany: jest.fn(), createMany: jest.fn() },
  feedback: { updateMany: jest.fn() },
  streakFreezeUsage: { findMany: jest.fn(), updateMany: jest.fn() },
};

const mockPreferences = { findByUserId: jest.fn() };

// ── Tests ────────────────────────────────────────────────────────────

describe('AccountMergeService', () => {
  let service: AccountMergeService;

  beforeEach(async () => {
    jest.clearAllMocks();
    mockPrismaService.multiplayerRoom.findMany.mockResolvedValue([]);
    mockPrismaService.roomPlayer.findMany.mockResolvedValue([]);
    mockPrismaService.gameSession.findMany.mockResolvedValue([]);
    mockPrismaService.streakFreezeUsage.findMany.mockResolvedValue([]);
    mockPrismaService.stats.findUniqueOrThrow.mockResolvedValue(
      makeStats(SURVIVOR),
    );
    mockPreferences.findByUserId.mockResolvedValue({ timezone: 'UTC' });
    mockPrismaService.user.findUniqueOrThrow.mockImplementation(
      ({ where }: { where: { id: string } }) =>
        Promise.resolve({
          id: where.id,
          answeredQuestionIds: where.id === SOURCE ? ['q1'] : ['q2'],
          streakFreezes: where.id === SOURCE ? 2 : 1,
          isTrusted: where.id === SOURCE,
          isAdmin: where.id === SOURCE,
        }),
    );

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AccountMergeService,
        { provide: PrismaService, useValue: mockPrismaService },
        { provide: UserPreferencesRepository, useValue: mockPreferences },
      ],
    }).compile();
    service = module.get(AccountMergeService);
  });

  it('sums totals and takes the higher best streak', async () => {
    mockPrismaService.stats.findMany.mockResolvedValue([
      makeStats(SOURCE, {
        totalGames: 6,
        totalWins: 5,
        currentStreak: 6,
        bestStreak: 6,
        roundDistribution: [1, 1, 1, 1, 1, 0, 0],
        lastWinDate: new Date('2026-02-01'),
      }),
      makeStats(SURVIVOR, {
        totalGames: 10,
        totalWins: 4,
        currentStreak: 2,
        bestStreak: 9,
        roundDistribution: [0, 2, 0, 1, 0, 1, 0],
        lastWinDate: new Date('2026-01-15'),
      }),
    ]);

    await service.merge(SOURCE, SURVIVOR);

    expect(mockPrismaService.stats.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId_mode: { userId: SURVIVOR, mode: GameMode.DAILY } },
        data: expect.objectContaining({
          totalGames: 16,
          totalWins: 9,
          bestStreak: 9,
          roundDistribution: [1, 3, 1, 2, 1, 1, 0],
        }),
      }),
    );
  });

  describe('the daily streak of two accounts that both had one', () => {
    const day = (iso: string) => new Date(`${iso}T12:00:00.000Z`);
    const daily = (iso: string, status: GameStatus = GameStatus.WON) => ({
      status,
      currentRound: 2,
      completedAt: day(iso),
      dailyDate: new Date(iso),
    });

    /** What the merge leaves in the row, given the games it has gathered. */
    async function mergedStreak(
      games: ReturnType<typeof daily>[],
      bestStreak = 1,
    ) {
      mockPrismaService.stats.findMany.mockResolvedValue([
        makeStats(SOURCE),
        makeStats(SURVIVOR),
      ]);
      mockPrismaService.stats.findUniqueOrThrow.mockResolvedValue(
        makeStats(SURVIVOR, { bestStreak }),
      );
      mockPrismaService.gameSession.findMany.mockImplementation(
        ({ where }: { where: { mode?: GameMode } }) =>
          Promise.resolve(where.mode ? games : []),
      );

      await service.merge(SOURCE, SURVIVOR);

      return mockPrismaService.stats.update.mock.lastCall![0].data;
    }

    it('leaves a dead streak dead when the other won today', async () => {
      const dead = ['2026-01-01', '2026-01-02', '2026-01-03'].map((d) =>
        daily(d),
      );

      expect(await mergedStreak([...dead, daily('2026-02-10')], 30)).toEqual({
        currentStreak: 1,
        lastWinDate: day('2026-02-10'),
        bestStreak: 30,
      });
    });

    it('joins two that meet, which can be a new best', async () => {
      const games = ['2026-01-01', '2026-01-02', '2026-01-03'].map((d) =>
        daily(d),
      );

      expect(await mergedStreak(games, 2)).toEqual({
        currentStreak: 3,
        lastWinDate: day('2026-01-03'),
        bestStreak: 3,
      });
    });

    it('ends it when the last daily of either was lost', async () => {
      const games = [daily('2026-01-01'), daily('2026-01-02', GameStatus.LOST)];

      expect(await mergedStreak(games)).toMatchObject({ currentStreak: 0 });
    });

    // Losing a daily and winning it again as a guest must not undo the loss.
    it('counts the finished games that hold their date, once they are moved', async () => {
      await mergedStreak([]);

      const { findMany, updateMany } = mockPrismaService.gameSession;
      const read = findMany.mock.calls.findIndex(([arg]) => arg.where.mode);
      expect(findMany.mock.calls[read][0].where).toEqual({
        userId: SURVIVOR,
        mode: GameMode.DAILY,
        dailyDate: { not: null },
        status: { in: [GameStatus.WON, GameStatus.LOST] },
        completedAt: { not: null },
      });
      expect(findMany.mock.invocationCallOrder[read]).toBeGreaterThan(
        Math.max(...updateMany.mock.invocationCallOrder),
      );
    });
  });

  it('carries over a mode the survivor has never played', async () => {
    mockPrismaService.stats.findMany.mockResolvedValue([makeStats(SOURCE)]);

    await service.merge(SOURCE, SURVIVOR);

    expect(mockPrismaService.stats.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userId: SURVIVOR,
          mode: GameMode.DAILY,
        }),
      }),
    );
  });

  it('clears the source stats so the row can be deleted', async () => {
    mockPrismaService.stats.findMany.mockResolvedValue([makeStats(SOURCE)]);

    await service.merge(SOURCE, SURVIVOR);

    expect(mockPrismaService.stats.deleteMany).toHaveBeenCalledWith({
      where: { userId: SOURCE },
    });
  });

  it('never transfers isTrusted or isAdmin from the source', async () => {
    mockPrismaService.stats.findMany.mockResolvedValue([]);

    await service.merge(SOURCE, SURVIVOR);

    const update = mockPrismaService.user.update.mock.calls.find(
      ([arg]) => arg.where.id === SURVIVOR,
    );
    expect(update[0].data).not.toHaveProperty('isTrusted');
    expect(update[0].data).not.toHaveProperty('isAdmin');
  });

  it.each([
    ['adds the two balances', 2, 1, ['q1', 'q2'], 3],
    ['stops at the maximum', 4, 3, ['q1', 'q2', 'q3', 'q4'], 5],
    ['none for questions the account has had', 3, 0, ['had-1', 'had-2'], 0],
    ['one for each that is new to it', 3, 0, ['had-1', 'had-2', 'q3'], 1],
  ])('carries over the freezes: %s', async (...args) => {
    const [, source, survivor, answered, expected] = args;
    mockPrismaService.stats.findMany.mockResolvedValue([]);
    mockPrismaService.user.findUniqueOrThrow.mockImplementation(
      ({ where }: { where: { id: string } }) =>
        Promise.resolve({
          id: where.id,
          answeredQuestionIds:
            where.id === SOURCE ? answered : ['had-1', 'had-2'],
          streakFreezes: where.id === SOURCE ? source : survivor,
        }),
    );

    await service.merge(SOURCE, SURVIVOR);

    expect(mockPrismaService.user.update).toHaveBeenCalledWith({
      where: { id: SURVIVOR },
      data: expect.objectContaining({ streakFreezes: expected }),
    });
  });

  it('moves the freezes already used before the row they cascade from goes', async () => {
    mockPrismaService.stats.findMany.mockResolvedValue([]);

    await service.merge(SOURCE, SURVIVOR);

    const { updateMany } = mockPrismaService.streakFreezeUsage;
    expect(updateMany).toHaveBeenCalledWith({
      where: { userId: SOURCE },
      data: { userId: SURVIVOR },
    });
    expect(updateMany.mock.invocationCallOrder[0]).toBeLessThan(
      mockPrismaService.user.delete.mock.invocationCallOrder[0],
    );
  });

  it('unions the answered question ids', async () => {
    mockPrismaService.stats.findMany.mockResolvedValue([]);

    await service.merge(SOURCE, SURVIVOR);

    const update = mockPrismaService.user.update.mock.calls.find(
      ([arg]) => arg.where.id === SURVIVOR,
    );
    expect(update[0].data.answeredQuestionIds.sort()).toEqual(['q1', 'q2']);
  });

  it('drops a room membership the survivor already has', async () => {
    mockPrismaService.stats.findMany.mockResolvedValue([]);
    mockPrismaService.roomPlayer.findMany.mockImplementation(
      ({ where }: { where: { userId: string } }) =>
        Promise.resolve(
          where.userId === SOURCE
            ? [{ id: 'rp-1', roomId: 'room-1', userId: SOURCE }]
            : [{ id: 'rp-2', roomId: 'room-1', userId: SURVIVOR }],
        ),
    );

    await service.merge(SOURCE, SURVIVOR);

    expect(mockPrismaService.roomPlayer.delete).toHaveBeenCalledWith({
      where: { id: 'rp-1' },
    });
    expect(mockPrismaService.roomPlayer.update).not.toHaveBeenCalled();
  });

  it('moves a room membership the survivor does not have', async () => {
    mockPrismaService.stats.findMany.mockResolvedValue([]);
    mockPrismaService.roomPlayer.findMany.mockImplementation(
      ({ where }: { where: { userId: string } }) =>
        Promise.resolve(
          where.userId === SOURCE
            ? [{ id: 'rp-1', roomId: 'room-1', userId: SOURCE }]
            : [],
        ),
    );

    await service.merge(SOURCE, SURVIVOR);

    expect(mockPrismaService.roomPlayer.update).toHaveBeenCalledWith({
      where: { id: 'rp-1' },
      data: { userId: SURVIVOR },
    });
    expect(mockPrismaService.roomPlayer.delete).not.toHaveBeenCalled();
  });

  it.each([
    ['both are seated', [SOURCE, SURVIVOR], SOURCE],
    ['only the account is', [SURVIVOR], SOURCE],
    ['only the guest is', [SOURCE], SURVIVOR],
    ['neither is', [], SOURCE],
  ])(
    'in a room both played where %s, one of them gives up its rounds first',
    async (_, seated, released) => {
      mockPrismaService.stats.findMany.mockResolvedValue([]);
      mockPrismaService.multiplayerRoom.findMany.mockResolvedValue([
        { id: 'room-1', players: seated.map((userId) => ({ userId })) },
      ]);

      await service.merge(SOURCE, SURVIVOR);

      const inRoom = { userId: released, multiplayerRoomId: 'room-1' };
      expect(mockPrismaService.gameSession.updateMany.mock.calls).toEqual([
        [
          {
            where: { ...inRoom, status: GameStatus.PLAYING },
            data: { status: GameStatus.ABANDONED },
          },
        ],
        [{ where: inRoom, data: { multiplayerRoomId: null } }],
        [{ where: { userId: SOURCE }, data: { userId: SURVIVOR } }],
      ]);
    },
  );

  it('rehosts the rooms the source created', async () => {
    mockPrismaService.stats.findMany.mockResolvedValue([]);

    await service.merge(SOURCE, SURVIVOR);

    expect(mockPrismaService.multiplayerRoom.updateMany).toHaveBeenCalledWith({
      where: { hostId: SOURCE },
      data: { hostId: SURVIVOR },
    });
  });

  it('reassigns game sessions and gauntlet runs', async () => {
    mockPrismaService.stats.findMany.mockResolvedValue([]);

    await service.merge(SOURCE, SURVIVOR);

    expect(mockPrismaService.gameSession.updateMany).toHaveBeenCalledWith({
      where: { userId: SOURCE },
      data: { userId: SURVIVOR },
    });
    expect(mockPrismaService.gauntletRun.updateMany).toHaveBeenCalledWith({
      where: { userId: SOURCE },
      data: { userId: SURVIVOR },
    });
  });

  describe('when both played the same daily', () => {
    const DATE = new Date('2026-12-25');

    function withDailies(source: GameStatus, survivor: GameStatus) {
      mockPrismaService.stats.findMany.mockResolvedValue([]);
      mockPrismaService.gameSession.findMany.mockImplementation(
        ({ where }: { where: { userId: string } }) =>
          Promise.resolve(
            where.userId === SOURCE
              ? [
                  { id: 'guest-daily', dailyDate: DATE, status: source },
                  {
                    id: 'guest-only',
                    dailyDate: new Date('2026-12-24'),
                    status: GameStatus.WON,
                  },
                ]
              : [
                  {
                    id: 'account-daily',
                    dailyDate: new Date(DATE),
                    status: survivor,
                  },
                ],
          ),
      );
    }

    it.each([
      [GameStatus.WON, GameStatus.LOST, 'guest-daily', {}],
      [GameStatus.WON, GameStatus.PLAYING, 'account-daily', closed()],
      [GameStatus.PLAYING, GameStatus.LOST, 'guest-daily', closed()],
      [GameStatus.PLAYING, GameStatus.PLAYING, 'guest-daily', closed()],
    ])(
      'with the guest %s and the account %s, %s gives up the date',
      async (source, survivor, loser, extra) => {
        withDailies(source, survivor);

        await service.merge(SOURCE, SURVIVOR);

        expect(mockPrismaService.gameSession.update.mock.calls).toEqual([
          [{ where: { id: loser }, data: { dailyDate: null, ...extra } }],
        ]);
      },
    );

    it('gives up the date before the games change hands', async () => {
      withDailies(GameStatus.WON, GameStatus.WON);

      await service.merge(SOURCE, SURVIVOR);

      const [released] =
        mockPrismaService.gameSession.update.mock.invocationCallOrder;
      const [moved] =
        mockPrismaService.gameSession.updateMany.mock.invocationCallOrder;
      expect(released).toBeLessThan(moved);
    });

    function closed() {
      return { status: GameStatus.ABANDONED };
    }
  });

  it('refuses to merge away a row that has an account', async () => {
    mockPrismaService.stats.findMany.mockResolvedValue([]);
    mockPrismaService.user.findUniqueOrThrow.mockImplementation(
      ({ where }: { where: { id: string } }) =>
        Promise.resolve({
          id: where.id,
          answeredQuestionIds: [],
          spotifyUserId: where.id === SOURCE ? 'spotify-1' : 'spotify-2',
        }),
    );

    await expect(service.merge(SOURCE, SURVIVOR)).rejects.toThrow(
      'Cannot merge away an account',
    );
    expect(mockPrismaService.user.delete).not.toHaveBeenCalled();
  });

  it('refuses to merge away a Google-only account', async () => {
    mockPrismaService.stats.findMany.mockResolvedValue([]);
    mockPrismaService.user.findUniqueOrThrow.mockImplementation(
      ({ where }: { where: { id: string } }) =>
        Promise.resolve({
          id: where.id,
          answeredQuestionIds: [],
          googleUserId: where.id === SOURCE ? 'google-1' : null,
        }),
    );

    await expect(service.merge(SOURCE, SURVIVOR)).rejects.toThrow(
      'Cannot merge away an account',
    );
    expect(mockPrismaService.user.delete).not.toHaveBeenCalled();
  });

  it('sums distributions over the longer of the two', async () => {
    mockPrismaService.stats.findMany.mockResolvedValue([
      makeStats(SOURCE, { roundDistribution: [1, 1, 1, 1, 1, 1, 1, 5] }),
      makeStats(SURVIVOR, { roundDistribution: [1, 0, 0, 0, 0, 0, 0] }),
    ]);

    await service.merge(SOURCE, SURVIVOR);

    expect(mockPrismaService.stats.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          roundDistribution: [2, 1, 1, 1, 1, 1, 1, 5],
        }),
      }),
    );
  });

  it('deletes the source row last', async () => {
    mockPrismaService.stats.findMany.mockResolvedValue([]);

    await service.merge(SOURCE, SURVIVOR);

    expect(mockPrismaService.user.delete).toHaveBeenCalledWith({
      where: { id: SOURCE },
    });
  });
  describe('absorbGoogleOnly', () => {
    const VERIFIED_AT = new Date('2026-11-14');
    let rows: Record<string, Record<string, unknown>>;

    /** Rows that change when updated, as merge() re-reads the source. */
    function withRows(source: object, survivor: object) {
      rows = {
        [SOURCE]: {
          id: SOURCE,
          answeredQuestionIds: [],
          streakFreezes: 0,
          ...source,
        },
        [SURVIVOR]: {
          id: SURVIVOR,
          answeredQuestionIds: [],
          streakFreezes: 0,
          ...survivor,
        },
      };
      mockPrismaService.user.findUniqueOrThrow.mockImplementation(
        ({ where }: { where: { id: string } }) =>
          Promise.resolve({ ...rows[where.id] }),
      );
      mockPrismaService.user.update.mockImplementation(
        ({ where, data }: { where: { id: string }; data: object }) => {
          rows[where.id] = { ...rows[where.id], ...data };
          return Promise.resolve(rows[where.id]);
        },
      );
    }

    beforeEach(() => {
      mockPrismaService.stats.findMany.mockResolvedValue([]);
      mockPrismaService.trackGroupMember.findMany.mockResolvedValue([]);
    });

    const googleOnly = {
      googleUserId: 'google-1',
      email: 'player@example.com',
      emailVerifiedAt: VERIFIED_AT,
    };

    it('hands the Google account and its address to the survivor', async () => {
      withRows(googleOnly, { spotifyUserId: 'spotify-1' });

      await service.absorbGoogleOnly(SOURCE, SURVIVOR);

      expect(rows[SURVIVOR]).toMatchObject({
        googleUserId: 'google-1',
        email: 'player@example.com',
        emailVerifiedAt: VERIFIED_AT,
      });
      expect(mockPrismaService.user.delete).toHaveBeenCalledWith({
        where: { id: SOURCE },
      });
    });

    it('keeps the survivor its own address', async () => {
      withRows(googleOnly, { email: 'mine@example.com', passwordHash: 'h' });

      await service.absorbGoogleOnly(SOURCE, SURVIVOR);

      expect(rows[SURVIVOR]).toMatchObject({
        googleUserId: 'google-1',
        email: 'mine@example.com',
      });
    });

    it('brings group memberships along, except groups already shared', async () => {
      withRows(googleOnly, { spotifyUserId: 'spotify-1' });
      mockPrismaService.trackGroupMember.findMany.mockImplementation(
        ({ where }: { where: { userId: string } }) =>
          Promise.resolve(
            where.userId === SOURCE
              ? [
                  { userId: SOURCE, trackGroupId: 'g1', origin: null },
                  { userId: SOURCE, trackGroupId: 'shared', origin: null },
                ]
              : [{ userId: SURVIVOR, trackGroupId: 'shared', origin: null }],
          ),
      );

      await service.absorbGoogleOnly(SOURCE, SURVIVOR);

      expect(
        mockPrismaService.trackGroupMember.createMany,
      ).toHaveBeenCalledWith({
        data: [{ userId: SURVIVOR, trackGroupId: 'g1', origin: null }],
      });
    });

    it('brings freezes and their history along, but no privilege', async () => {
      withRows(
        {
          ...googleOnly,
          streakFreezes: 4,
          answeredQuestionIds: ['q1', 'q2', 'q3', 'q4'],
          isTrusted: true,
          isAdmin: true,
        },
        {
          spotifyUserId: 'spotify-1',
          streakFreezes: 2,
          isTrusted: false,
          isAdmin: false,
        },
      );

      await service.absorbGoogleOnly(SOURCE, SURVIVOR);

      expect(rows[SURVIVOR]).toMatchObject({
        streakFreezes: 5,
        isTrusted: false,
        isAdmin: false,
      });
      expect(
        mockPrismaService.streakFreezeUsage.updateMany,
      ).toHaveBeenCalledWith({
        where: { userId: SOURCE },
        data: { userId: SURVIVOR },
      });
    });

    it('moves feedback rather than leaving it without an author', async () => {
      withRows(googleOnly, { spotifyUserId: 'spotify-1' });

      await service.absorbGoogleOnly(SOURCE, SURVIVOR);

      expect(mockPrismaService.feedback.updateMany).toHaveBeenCalledWith({
        where: { userId: SOURCE },
        data: { userId: SURVIVOR },
      });
    });

    it.each([
      ['has Spotify', { ...googleOnly, spotifyUserId: 'spotify-2' }],
      ['has a password', { ...googleOnly, passwordHash: 'hash' }],
      ['has no Google account', { email: 'x@example.com' }],
    ])('refuses a source that %s', async (_, source) => {
      withRows(source, { spotifyUserId: 'spotify-1' });

      await expect(service.absorbGoogleOnly(SOURCE, SURVIVOR)).rejects.toThrow(
        'Only a Google-only account can be folded',
      );
      expect(mockPrismaService.user.delete).not.toHaveBeenCalled();
    });

    it('refuses a survivor that already has Google', async () => {
      withRows(googleOnly, { googleUserId: 'google-2' });

      await expect(service.absorbGoogleOnly(SOURCE, SURVIVOR)).rejects.toThrow(
        'The survivor already has Google',
      );
      expect(mockPrismaService.user.delete).not.toHaveBeenCalled();
    });
  });
});
