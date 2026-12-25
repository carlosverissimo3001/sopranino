import { Injectable } from '@nestjs/common';
import { PrismaService } from '@prisma/prisma.service';
import { GameMode, GameSession, GameStatus, Track, User } from '@prisma/client';
import { InputJsonValue } from '@prisma/client/runtime/client';
import { GuessHistoryDto } from '../../game/dto/guess/guess-history.dto';

export type SessionWithTrack = GameSession & { track: Track };

export type SessionWithTrackAndUser = GameSession & {
  track: Track;
  user: Pick<User, 'displayName' | 'avatarUrl'>;
};

@Injectable()
export class MultiplayerGameSessionRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findPlayerSessions(
    userId: string,
    roomId: string,
  ): Promise<SessionWithTrack[]> {
    return this.prisma.gameSession.findMany({
      where: { userId, multiplayerRoomId: roomId, mode: GameMode.MULTIPLAYER },
      orderBy: { createdAt: 'asc' },
      include: { track: true },
    });
  }

  /**
   * Starts the player's round, or hands back the one already started. Two
   * fetches of a round sent at once both get here; the insert skips a clash on
   * the (user, room, track) key rather than failing, and both read back the
   * one row.
   */
  async createSession(
    userId: string,
    roomId: string,
    trackId: string,
  ): Promise<SessionWithTrack> {
    await this.prisma.gameSession.createMany({
      data: [
        {
          userId,
          playlistId: `multiplayer-${roomId}`,
          mode: GameMode.MULTIPLAYER,
          trackId,
          currentRound: 0,
          guesses: [],
          status: GameStatus.PLAYING,
          multiplayerRoomId: roomId,
        },
      ],
      skipDuplicates: true,
    });
    return this.prisma.gameSession.findUniqueOrThrow({
      where: {
        userId_multiplayerRoomId_trackId: {
          userId,
          multiplayerRoomId: roomId,
          trackId,
        },
      },
      include: { track: true },
    });
  }

  async findActiveSession(
    userId: string,
    roomId: string,
  ): Promise<SessionWithTrack | null> {
    return this.prisma.gameSession.findFirst({
      where: {
        userId,
        multiplayerRoomId: roomId,
        mode: GameMode.MULTIPLAYER,
        status: GameStatus.PLAYING,
      },
      orderBy: { createdAt: 'asc' },
      include: { track: true },
    });
  }

  /**
   * Moves a round on from `fromRound` only if it is still playing that round,
   * so of two guesses sent at once only one lands. Returns whether this call
   * won the round.
   */
  async updateSessionProgress(
    sessionId: string,
    data: {
      fromRound: number;
      currentRound: number;
      guesses: GuessHistoryDto[];
      status: GameStatus;
      completedAt?: Date | null;
    },
  ): Promise<boolean> {
    const { count } = await this.prisma.gameSession.updateMany({
      where: {
        id: sessionId,
        currentRound: data.fromRound,
        status: GameStatus.PLAYING,
      },
      data: {
        currentRound: data.currentRound,
        guesses: data.guesses as unknown as InputJsonValue,
        status: data.status,
        completedAt: data.completedAt ?? null,
      },
    });
    return count === 1;
  }

  async countCompletedByPlayer(roomId: string): Promise<Map<string, number>> {
    const rows = await this.prisma.gameSession.groupBy({
      by: ['userId'],
      where: {
        multiplayerRoomId: roomId,
        mode: GameMode.MULTIPLAYER,
        status: { not: GameStatus.PLAYING },
      },
      _count: { _all: true },
    });
    return new Map(rows.map((row) => [row.userId, row._count._all]));
  }

  async findAllRoomSessions(
    roomId: string,
  ): Promise<SessionWithTrackAndUser[]> {
    return this.prisma.gameSession.findMany({
      where: { multiplayerRoomId: roomId, mode: GameMode.MULTIPLAYER },
      include: {
        track: true,
        user: { select: { displayName: true, avatarUrl: true } },
      },
      orderBy: { createdAt: 'asc' },
    });
  }
}
