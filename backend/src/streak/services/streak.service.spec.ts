import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { GameMode } from '@prisma/client';
import { StreakService } from './streak.service';
import { PrismaService } from '@prisma/prisma.service';
import { AuthService } from '@auth/services/auth.service';
import { GameStatsService } from '../../game/services/game-stats.service';
import { GameStatsEntity } from '../../game/entities/game-stats.entity';
import { UserPreferencesService } from '../../user-preferences/services/user-preferences.service';
import { subDays, startOfDay } from 'date-fns';

jest.mock('@transaction/transaction.store', () => ({
  ...jest.requireActual('@transaction/transaction.store'),
  getBasePrismaClient: () => ({
    $transaction: (fn: (tx: unknown) => Promise<unknown>) => fn({}),
  }),
}));

// ── Constants ────────────────────────────────────────────────────────

const USER_ID = 'user-1';
const SESSION_ID = 'session-1';

// ── Factories ────────────────────────────────────────────────────────

const DEFAULT_USER = {
  id: USER_ID,
  spotifyUserId: 'spotify-1',
  displayName: 'Test User',
  isTrusted: true,
  streakFreezes: 3,
};

function makeUser(overrides: Partial<typeof DEFAULT_USER> = {}) {
  return { ...DEFAULT_USER, ...overrides };
}

function makeDailyStats(
  overrides: Partial<GameStatsEntity> = {},
): GameStatsEntity {
  return {
    userId: USER_ID,
    mode: GameMode.DAILY,
    currentStreak: 5,
    bestStreak: 10,
    totalGames: 20,
    totalWins: 15,
    roundDistribution: [2, 3, 4, 3, 2, 1, 5],
    lastWinDate: undefined,
    ...overrides,
  };
}

// ── Mocks ────────────────────────────────────────────────────────────

const mockPrismaService = {
  streakFreezeUsage: {
    findMany: jest.fn(),
    create: jest.fn(),
  },
  user: { updateMany: jest.fn() },
  stats: { updateMany: jest.fn() },
};

const mockAuthService = {
  getUserBySessionId: jest.fn(),
};

const mockGameStatsService = {
  getDailyStats: jest.fn(),
};

const mockUserPreferencesService = {
  getUserTimezone: jest.fn().mockResolvedValue('UTC'),
};

// ── Test Suite ───────────────────────────────────────────────────────

// Fixed reference date: 2026-03-15T12:00:00Z (a Sunday)
const FAKE_NOW = new Date('2026-03-15T12:00:00.000Z');
const TODAY = startOfDay(FAKE_NOW);

describe('StreakService', () => {
  let service: StreakService;

  beforeAll(() => {
    jest.useFakeTimers({ now: FAKE_NOW });
  });

  afterAll(() => {
    jest.useRealTimers();
  });

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        StreakService,
        { provide: PrismaService, useValue: mockPrismaService },
        { provide: AuthService, useValue: mockAuthService },
        { provide: GameStatsService, useValue: mockGameStatsService },
        {
          provide: UserPreferencesService,
          useValue: mockUserPreferencesService,
        },
      ],
    }).compile();

    service = module.get<StreakService>(StreakService);
    jest.clearAllMocks();
  });

  // ── getStreakStatus ──────────────────────────────────────────────

  describe('getStreakStatus', () => {
    it('does not call a day missed when its song was won the evening before', async () => {
      mockAuthService.getUserBySessionId.mockResolvedValue(makeUser());
      mockUserPreferencesService.getUserTimezone.mockResolvedValueOnce(
        'America/Los_Angeles',
      );
      mockGameStatsService.getDailyStats.mockResolvedValue(
        makeDailyStats({
          lastWinDate: new Date('2026-03-14T02:30:00.000Z'),
          lastSongWon: new Date('2026-03-14T00:00:00.000Z'),
        }),
      );

      await expect(service.getStreakStatus(SESSION_ID)).resolves.toMatchObject({
        streakAtRisk: false,
        gapDays: 0,
      });
    });

    it('should return playedToday=true when user won today', async () => {
      mockAuthService.getUserBySessionId.mockResolvedValue(makeUser());
      mockGameStatsService.getDailyStats.mockResolvedValue(
        makeDailyStats({ lastWinDate: FAKE_NOW, currentStreak: 5 }),
      );

      const result = await service.getStreakStatus(SESSION_ID);

      expect(result.playedToday).toBe(true);
      expect(result.streakAtRisk).toBe(false);
      expect(result.currentStreak).toBe(5);
    });

    it('should return streakAtRisk=true when gap > 1 day', async () => {
      mockAuthService.getUserBySessionId.mockResolvedValue(makeUser());
      mockGameStatsService.getDailyStats.mockResolvedValue(
        makeDailyStats({
          lastWinDate: subDays(FAKE_NOW, 3),
          currentStreak: 5,
        }),
      );

      const result = await service.getStreakStatus(SESSION_ID);

      expect(result.streakAtRisk).toBe(true);
      expect(result.gapDays).toBe(2);
      expect(result.canSaveStreak).toBe(true);
    });

    it('should return canSaveStreak=false when not enough freezes', async () => {
      mockAuthService.getUserBySessionId.mockResolvedValue(
        makeUser({ streakFreezes: 0 }),
      );
      mockGameStatsService.getDailyStats.mockResolvedValue(
        makeDailyStats({
          lastWinDate: subDays(FAKE_NOW, 3),
          currentStreak: 5,
        }),
      );

      const result = await service.getStreakStatus(SESSION_ID);

      expect(result.streakAtRisk).toBe(true);
      expect(result.canSaveStreak).toBe(false);
    });

    it('lets a player who is not trusted save their streak', async () => {
      mockAuthService.getUserBySessionId.mockResolvedValue(
        makeUser({ isTrusted: false }),
      );
      mockGameStatsService.getDailyStats.mockResolvedValue(
        makeDailyStats({
          lastWinDate: subDays(FAKE_NOW, 3),
          currentStreak: 5,
        }),
      );

      const result = await service.getStreakStatus(SESSION_ID);

      expect(result.canSaveStreak).toBe(true);
    });

    it('should not flag streak at risk when streak is 0', async () => {
      mockAuthService.getUserBySessionId.mockResolvedValue(makeUser());
      mockGameStatsService.getDailyStats.mockResolvedValue(
        makeDailyStats({
          lastWinDate: subDays(FAKE_NOW, 5),
          currentStreak: 0,
        }),
      );

      const result = await service.getStreakStatus(SESSION_ID);

      expect(result.streakAtRisk).toBe(false);
    });

    it('should handle first-time user with no lastWinDate', async () => {
      mockAuthService.getUserBySessionId.mockResolvedValue(makeUser());
      mockGameStatsService.getDailyStats.mockResolvedValue(
        makeDailyStats({ lastWinDate: undefined, currentStreak: 0 }),
      );

      const result = await service.getStreakStatus(SESSION_ID);

      expect(result.playedToday).toBe(false);
      expect(result.streakAtRisk).toBe(false);
      expect(result.gapDays).toBe(0);
    });
  });

  // ── getFreezeUsagesInRange ──────────────────────────────────────

  describe('getFreezeUsagesInRange', () => {
    it('should query prisma with timezone-aware date range', async () => {
      mockPrismaService.streakFreezeUsage.findMany.mockResolvedValue([]);

      await service.getFreezeUsagesInRange(USER_ID, '2026-03-01', '2026-03-15');

      expect(mockPrismaService.streakFreezeUsage.findMany).toHaveBeenCalledWith(
        {
          where: {
            userId: USER_ID,
            coveredFrom: { gte: new Date('2026-03-01T00:00:00.000Z') },
            coveredTo: { lt: new Date('2026-03-16T00:00:00.000Z') },
          },
          orderBy: { createdAt: 'desc' },
        },
      );
    });
  });

  // ── useFreeze ───────────────────────────────────────────────────

  describe('useFreeze', () => {
    it('should throw when no streak to save', async () => {
      mockAuthService.getUserBySessionId.mockResolvedValue(makeUser());
      mockGameStatsService.getDailyStats.mockResolvedValue(
        makeDailyStats({ currentStreak: 0 }),
      );

      await expect(service.useFreeze(SESSION_ID)).rejects.toThrow(
        BadRequestException,
      );
    });

    it('should throw when streak is not at risk (won yesterday)', async () => {
      mockAuthService.getUserBySessionId.mockResolvedValue(makeUser());
      mockGameStatsService.getDailyStats.mockResolvedValue(
        makeDailyStats({
          lastWinDate: subDays(FAKE_NOW, 1),
          currentStreak: 5,
        }),
      );

      await expect(service.useFreeze(SESSION_ID)).rejects.toThrow(
        'Streak is not at risk',
      );
    });

    it('should throw when not enough freezes', async () => {
      mockAuthService.getUserBySessionId.mockResolvedValue(
        makeUser({ streakFreezes: 1 }),
      );
      mockGameStatsService.getDailyStats.mockResolvedValue(
        makeDailyStats({
          lastWinDate: subDays(FAKE_NOW, 4),
          currentStreak: 5,
        }),
      );

      await expect(service.useFreeze(SESSION_ID)).rejects.toThrow(
        'Not enough freezes',
      );
    });

    describe('with two missed days and the freezes to cover them', () => {
      const lastWin = subDays(TODAY, 3);

      beforeEach(() => {
        mockAuthService.getUserBySessionId.mockResolvedValue(
          makeUser({ streakFreezes: 5 }),
        );
        mockGameStatsService.getDailyStats.mockResolvedValue(
          makeDailyStats({ lastWinDate: lastWin, currentStreak: 5 }),
        );
        mockPrismaService.stats.updateMany.mockResolvedValue({ count: 1 });
        mockPrismaService.user.updateMany.mockResolvedValue({ count: 1 });
      });

      it('moves the streak over the gap, pays for it and records it', async () => {
        await service.useFreeze(SESSION_ID);

        expect(mockPrismaService.stats.updateMany).toHaveBeenCalledWith({
          where: {
            userId: USER_ID,
            mode: GameMode.DAILY,
            lastWinDate: lastWin,
            currentStreak: 5,
          },
          data: {
            lastWinDate: subDays(TODAY, 1),
            currentStreak: 7,
            bestStreak: 10,
          },
        });
        expect(mockPrismaService.user.updateMany).toHaveBeenCalledWith({
          where: { id: USER_ID, streakFreezes: { gte: 2 } },
          data: { streakFreezes: { decrement: 2 } },
        });
        expect(mockPrismaService.streakFreezeUsage.create).toHaveBeenCalledWith(
          {
            data: {
              userId: USER_ID,
              freezesUsed: 2,
              gapDays: 2,
              streakAtTime: 5,
              coveredFrom: subDays(TODAY, 2),
              coveredTo: subDays(TODAY, 1),
            },
          },
        );
      });

      it('pays nothing when another request has already moved the streak', async () => {
        mockPrismaService.stats.updateMany.mockResolvedValue({ count: 0 });

        await expect(service.useFreeze(SESSION_ID)).rejects.toThrow(
          ConflictException,
        );
        expect(mockPrismaService.user.updateMany).not.toHaveBeenCalled();
        expect(
          mockPrismaService.streakFreezeUsage.create,
        ).not.toHaveBeenCalled();
      });

      it('fails, undoing the streak, when the freezes went in the meantime', async () => {
        mockPrismaService.user.updateMany.mockResolvedValue({ count: 0 });

        await expect(service.useFreeze(SESSION_ID)).rejects.toThrow(
          'Not enough freezes',
        );
        expect(
          mockPrismaService.streakFreezeUsage.create,
        ).not.toHaveBeenCalled();
      });
    });
  });
});
