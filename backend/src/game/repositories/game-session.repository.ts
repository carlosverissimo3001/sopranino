import { Injectable } from '@nestjs/common';
import { PrismaService } from '@prisma/prisma.service';
import { Prisma, GameStatus, GameMode } from '@prisma/client';
import { InputJsonValue } from '@prisma/client/runtime/client';
import { GuessHistoryDto } from '../dto/guess/guess-history.dto';
import { GameSessionEntity } from '../entities/game-session.entity';
import { FindGameSessionsDto } from '../dto/session/find-game-sessions.dto';
import {
  mapGameSession,
  mapTrack,
  PrismaGameSessionResult,
} from '../../utils/mappers';
import { TrackEntity } from '../../track/entities/track.entity';
import { skipTake } from '../../utils/pagination/paginate';
import { dailyDateIn } from '../../daily/utils/daily-date';

@Injectable()
export class GameSessionRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Creates a new game session (optionally inside a transaction).
   * @param data - The game session data to create
   */
  async createSession(
    data: Prisma.GameSessionCreateInput,
  ): Promise<GameSessionEntity> {
    const createdSession = await this.prisma.gameSession.create({ data });
    return mapGameSession(createdSession as PrismaGameSessionResult);
  }

  async findMany(
    where: Prisma.GameSessionWhereInput,
  ): Promise<GameSessionEntity[]> {
    const sessions = await this.prisma.gameSession.findMany({ where });
    return sessions.map((s) => mapGameSession(s as PrismaGameSessionResult));
  }

  /**
   * Finds a game session by its ID
   * @param id - The ID of the game session
   * @returns The GameSession if found, null otherwise
   */
  async findById(id: string): Promise<GameSessionEntity | null> {
    const gameSession = await this.prisma.gameSession.findUnique({
      where: { id },
    });
    return gameSession
      ? mapGameSession(gameSession as PrismaGameSessionResult)
      : null;
  }

  /**
   * Finds a game session by ID with its track relation in a single query.
   */
  async findByIdWithTrack(id: string): Promise<GameSessionEntity | null> {
    const result = await this.prisma.gameSession.findUnique({
      where: { id },
      include: { track: true },
    });
    if (!result) {
      return null;
    }
    return mapGameSession(result as PrismaGameSessionResult);
  }

  /**
   * Updates the progress of a game session
   * @param id - The ID of the game session to update
   * @param updateData - The data to update (currentRound, guesses, status, completedAt)
   * @returns The updated GameSession
   */
  /**
   * Moves a game on from `fromRound`, but only if it is still playing that
   * round. Two guesses sent at once for the same round both read it, so the
   * write is the claim: the second waits on the first's row lock, sees the
   * round has moved, and changes nothing. Returns whether this call won.
   */
  async updateSessionProgress(
    id: string,
    updateData: {
      fromRound: number;
      currentRound: number;
      guesses: GuessHistoryDto[];
      status: GameStatus;
      completedAt?: Date;
      choiceTrackIds?: string[];
    },
  ): Promise<boolean> {
    const { count } = await this.prisma.gameSession.updateMany({
      where: {
        id,
        currentRound: updateData.fromRound,
        status: GameStatus.PLAYING,
      },
      data: {
        currentRound: updateData.currentRound,
        guesses: updateData.guesses as unknown as InputJsonValue,
        status: updateData.status,
        completedAt: updateData.completedAt ?? null,
        ...(updateData.choiceTrackIds && {
          choiceTrackIds: updateData.choiceTrackIds,
        }),
      },
    });
    return count === 1;
  }

  async updateMany(
    where: Prisma.GameSessionWhereInput,
    updateData: Partial<Prisma.GameSessionUpdateInput>,
  ): Promise<number> {
    const result = await this.prisma.gameSession.updateMany({
      where,
      data: updateData,
    });
    return result.count;
  }

  /**
   * The daily a player has started for their own today, if any: the session
   * keyed by the date where they are, not by when it was created.
   */
  async findTodayDailySession(
    userId: string,
    timezone: string,
  ): Promise<GameSessionEntity | null> {
    return this.findDailySession(userId, dailyDateIn(timezone));
  }

  async findDailySession(
    userId: string,
    dailyDate: Date,
  ): Promise<GameSessionEntity | null> {
    const session = await this.prisma.gameSession.findUnique({
      where: { userId_dailyDate: { userId, dailyDate } },
    });
    return session ? mapGameSession(session as PrismaGameSessionResult) : null;
  }

  /**
   * Starts the player's daily for a date, or hands back the one already
   * started. Two starts sent at once both get here; the insert skips a clash
   * on the (user, date) key rather than failing, which inside a transaction
   * would abort everything after it, and both callers read back the one row.
   */
  async createDailySession({
    userId,
    trackId,
    playlistId,
    dailyDate,
  }: {
    userId: string;
    trackId: string;
    playlistId: string;
    dailyDate: Date;
  }): Promise<GameSessionEntity> {
    await this.prisma.gameSession.createMany({
      data: [
        {
          userId,
          trackId,
          playlistId,
          dailyDate,
          mode: GameMode.DAILY,
          currentRound: 0,
          guesses: [],
          status: GameStatus.PLAYING,
        },
      ],
      skipDuplicates: true,
    });
    const session = await this.findDailySession(userId, dailyDate);
    if (!session) {
      throw new Error(
        `Daily for ${userId} on ${dailyDate.toISOString()} vanished`,
      );
    }
    return session;
  }

  /**
   * For a given user and mode, finds an active game session (status = PLAYING).
   * This is used to prevent starting multiple sessions at the same time.
   * @param userId - The ID of the user
   * @param mode - The game mode (e.g. DAILY, NORMAL)
   * @returns The active GameSession if found, null otherwise
   * */
  /**
   * Both ids are required rather than optional: Prisma drops an undefined
   * filter, which quietly turned this into "any active round in this mode" and
   * handed a player the round they left open somewhere else.
   */
  /** Songs this player has had from a playlist, newest first, one per song. */
  async findPlayedTracks(
    userId: string,
    playlistId: string,
    excludeTrackId: string,
  ): Promise<TrackEntity[]> {
    const sessions = await this.prisma.gameSession.findMany({
      where: { userId, playlistId, trackId: { not: excludeTrackId } },
      distinct: ['trackId'],
      orderBy: { createdAt: 'desc' },
      take: 200,
      select: { track: true },
    });
    return sessions.map((session) => mapTrack(session.track));
  }

  async findActiveSession(
    userId: string,
    mode: GameMode,
    playlistId: string,
    trackGroupId: string | null,
  ): Promise<GameSessionEntity | null> {
    const session = await this.prisma.gameSession.findFirst({
      where: {
        userId,
        mode,
        status: GameStatus.PLAYING,
        playlistId,
        trackGroupId,
      },
      orderBy: { createdAt: 'desc' },
    });
    return session ? mapGameSession(session as PrismaGameSessionResult) : null;
  }

  /**
   * Finds game sessions for a user with optional filters and pagination.
   */
  async findUserGameSessions(
    params: FindGameSessionsDto,
  ): Promise<{ items: GameSessionEntity[]; total: number }> {
    const {
      userId,
      mode,
      onlyCompleted,
      limit,
      page,
      search,
      status,
      from,
      to,
    } = params;

    const where: Prisma.GameSessionWhereInput = { userId };
    if (mode) {
      where.mode = mode;
    }
    if (status?.length) {
      where.status = { in: status };
    }
    if (onlyCompleted) {
      where.completedAt = { not: null };
    }

    // Date range filter on completedAt
    if (from || to) {
      where.completedAt = {
        ...(from ? { gte: from } : {}),
        ...(to ? { lte: to } : {}),
      };
    }

    // Search across track name, artist name, and album name
    if (search) {
      where.track = {
        OR: [
          { name: { contains: search, mode: 'insensitive' } },
          { artistName: { contains: search, mode: 'insensitive' } },
          { albumName: { contains: search, mode: 'insensitive' } },
        ],
      };
    }

    const [items, total] = await Promise.all([
      this.prisma.gameSession.findMany({
        where,
        orderBy: { completedAt: 'desc' },
        ...skipTake({ page, limit }),
      }),
      this.prisma.gameSession.count({ where }),
    ]);

    return {
      items: items.map((s) => mapGameSession(s as PrismaGameSessionResult)),
      total,
    };
  }

  /**
   * Closes the free-play games a player has guessed at, except the one they
   * are playing now. Returns how many this call closed, so of two starts sent
   * at once only one counts each.
   */
  async abandonGuessedGames(userId: string, exceptId: string): Promise<number> {
    return this.updateMany(
      {
        userId,
        id: { not: exceptId },
        mode: GameMode.ALL,
        status: GameStatus.PLAYING,
        currentRound: { gt: 0 },
      },
      { status: GameStatus.ABANDONED, completedAt: new Date() },
    );
  }

  async markAsAbandoned(id: string): Promise<GameSessionEntity> {
    const updatedSession = await this.prisma.gameSession.update({
      where: { id },
      data: {
        status: GameStatus.ABANDONED,
        completedAt: new Date(),
      },
    });
    return mapGameSession(updatedSession as PrismaGameSessionResult);
  }
}
