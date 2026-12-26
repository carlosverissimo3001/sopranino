import { BadRequestException, Injectable } from '@nestjs/common';
import { GameMode, GameStatus } from '@prisma/client';
import { PrismaService } from '@prisma/prisma.service';
import { Transactional } from '@transaction/transactional.decorator';
import { MAX_FREEZES } from '../../consts';
import {
  distributionIndex,
  tallyDaily,
} from '../../game/utils/stats-recompute';
import { UserPreferencesRepository } from '../../user-preferences/repositories/user-preferences.repository';
import { isTimezone } from '../../user-preferences/utils/timezone';

// Note(Charly): A lot of raw prisma calls in a non-repo file
// not ideal, we should be injecting gameSessionRepo, gauntletRepo...

@Injectable()
export class AccountMergeService {
  constructor(
    private readonly prismaService: PrismaService,
    private readonly userPreferencesRepository: UserPreferencesRepository,
  ) {}

  /**
   * Folds `sourceUserId` into `survivorUserId` and deletes the source. Nothing
   * the source carries may raise a privilege on the survivor.
   */
  @Transactional()
  async merge(sourceUserId: string, survivorUserId: string): Promise<void> {
    const [source, survivor] = await Promise.all([
      this.prismaService.user.findUniqueOrThrow({
        where: { id: sourceUserId },
      }),
      this.prismaService.user.findUniqueOrThrow({
        where: { id: survivorUserId },
      }),
    ]);

    // This deletes the source row, so it refuses anything that could be a
    // real account. The caller checks too; this is the primitive's own guard.
    if (source.spotifyUserId || source.googleUserId) {
      throw new BadRequestException('Cannot merge away an account');
    }

    const merged = await this.mergeStats(sourceUserId, survivorUserId);
    await this.releaseSharedRounds(sourceUserId, survivorUserId);
    await this.mergeRoomPlayers(sourceUserId, survivorUserId);
    await this.releaseSharedDailies(sourceUserId, survivorUserId);

    await this.prismaService.gameSession.updateMany({
      where: { userId: sourceUserId },
      data: { userId: survivorUserId },
    });
    await this.prismaService.gauntletRun.updateMany({
      where: { userId: sourceUserId },
      data: { userId: survivorUserId },
    });

    // Rooms cascade off their host, so an unclaimed room would vanish with the
    // source row rather than follow the player who made it.
    await this.prismaService.multiplayerRoom.updateMany({
      where: { hostId: sourceUserId },
      data: { hostId: survivorUserId },
    });

    // Cascades off the player too, and the history shows the days it covered.
    await this.prismaService.streakFreezeUsage.updateMany({
      where: { userId: sourceUserId },
      data: { userId: survivorUserId },
    });

    // Last, as it reads the games, the dates and the freezes moved above.
    if (merged.includes(GameMode.DAILY)) {
      await this.rebuildDailyStreak(survivorUserId);
    }

    // Freezes are earned by playing, by anyone, so they come along, but at most
    // one for each question the survivor has not had. A question earns one
    // freeze, and without the limit a fresh guest could answer the same ones
    // again and refill the account by signing in. isTrusted and isAdmin are
    // granted, and stay behind with the source row.
    const newQuestions = source.answeredQuestionIds.filter(
      (id) => !survivor.answeredQuestionIds.includes(id),
    );
    const carried = Math.min(source.streakFreezes, newQuestions.length);
    await this.prismaService.user.update({
      where: { id: survivorUserId },
      data: {
        streakFreezes: Math.min(survivor.streakFreezes + carried, MAX_FREEZES),
        answeredQuestionIds: Array.from(
          new Set([
            ...survivor.answeredQuestionIds,
            ...source.answeredQuestionIds,
          ]),
        ),
      },
    });

    await this.prismaService.user.delete({ where: { id: sourceUserId } });
  }

  /**
   * Folds an account whose only way in is Google into the survivor, which
   * takes that Google account over, and its address if it has none of its own.
   *
   * Only for the link flow, where the player has just proved both sides: they
   * are signed in to the survivor and Google vouched for the source. A source
   * with Spotify or a password has a way in of its own, and is refused.
   */
  @Transactional()
  async absorbGoogleOnly(
    sourceUserId: string,
    survivorUserId: string,
  ): Promise<void> {
    const [source, survivor] = await Promise.all([
      this.prismaService.user.findUniqueOrThrow({
        where: { id: sourceUserId },
      }),
      this.prismaService.user.findUniqueOrThrow({
        where: { id: survivorUserId },
      }),
    ]);

    if (!source.googleUserId || source.spotifyUserId || source.passwordHash) {
      throw new BadRequestException('Only a Google-only account can be folded');
    }
    if (survivor.googleUserId) {
      throw new BadRequestException('The survivor already has Google');
    }

    // A guest never has these, so merge() leaves them; an account may.
    await this.mergeGroupMemberships(sourceUserId, survivorUserId);
    await this.prismaService.feedback.updateMany({
      where: { userId: sourceUserId },
      data: { userId: survivorUserId },
    });

    // Released first: both columns are unique, and merge() refuses a row that
    // still holds a credential.
    await this.prismaService.user.update({
      where: { id: sourceUserId },
      data: { googleUserId: null, email: null, emailVerifiedAt: null },
    });

    await this.merge(sourceUserId, survivorUserId);

    const takeEmail = !survivor.email && !!source.email;
    await this.prismaService.user.update({
      where: { id: survivorUserId },
      data: {
        googleUserId: source.googleUserId,
        ...(takeEmail && {
          email: source.email,
          emailVerifiedAt: source.emailVerifiedAt,
        }),
      },
    });
  }

  /** Keyed on (user, group): a group both were in keeps the survivor's row. */
  private async mergeGroupMemberships(
    sourceUserId: string,
    survivorUserId: string,
  ): Promise<void> {
    const [sourceRows, survivorRows] = await Promise.all([
      this.prismaService.trackGroupMember.findMany({
        where: { userId: sourceUserId },
      }),
      this.prismaService.trackGroupMember.findMany({
        where: { userId: survivorUserId },
      }),
    ]);

    const joined = new Set(survivorRows.map((row) => row.trackGroupId));
    const moving = sourceRows.filter((row) => !joined.has(row.trackGroupId));

    if (moving.length > 0) {
      await this.prismaService.trackGroupMember.createMany({
        data: moving.map((row) => ({ ...row, userId: survivorUserId })),
      });
    }
    // The rest go with the source row, by cascade.
  }

  /** The modes both had played, whose rows are now one. */
  private async mergeStats(
    sourceUserId: string,
    survivorUserId: string,
  ): Promise<GameMode[]> {
    const merged: GameMode[] = [];
    const rows = await this.prismaService.stats.findMany({
      where: { userId: { in: [sourceUserId, survivorUserId] } },
    });

    const sourceRows = rows.filter((row) => row.userId === sourceUserId);

    for (const from of sourceRows) {
      const into = rows.find(
        (row) => row.userId === survivorUserId && row.mode === from.mode,
      );

      if (!into) {
        await this.prismaService.stats.create({
          data: { ...from, userId: survivorUserId },
        });
        continue;
      }

      await this.prismaService.stats.update({
        where: { userId_mode: { userId: survivorUserId, mode: from.mode } },
        data: {
          totalGames: into.totalGames + from.totalGames,
          totalWins: into.totalWins + from.totalWins,
          currentStreak: Math.max(into.currentStreak, from.currentStreak),
          bestStreak: Math.max(into.bestStreak, from.bestStreak),
          roundDistribution: sumDistributions(
            into.roundDistribution,
            from.roundDistribution,
          ),
          lastWinDate: laterOf(into.lastWinDate, from.lastWinDate),
        },
      });
      merged.push(from.mode);
    }

    // Stats do not cascade, so the source's rows must go before the row does.
    await this.prismaService.stats.deleteMany({
      where: { userId: sourceUserId },
    });
    return merged;
  }

  /**
   * A streak and the day it was last won only mean something together, and
   * neither row knows about the other's days: a dead streak would borrow the
   * other's win, and two that meet would count as one of them. So it is
   * counted again over the games of both. Only a game that holds its date
   * counts, or losing a daily and winning it again as a guest would undo the
   * loss.
   */
  private async rebuildDailyStreak(survivorUserId: string): Promise<void> {
    const [games, freezes, stats, { timezone }] = await Promise.all([
      this.prismaService.gameSession.findMany({
        where: {
          userId: survivorUserId,
          mode: GameMode.DAILY,
          dailyDate: { not: null },
          status: { in: [GameStatus.WON, GameStatus.LOST] },
          completedAt: { not: null },
        },
        orderBy: { completedAt: 'asc' },
        select: {
          status: true,
          currentRound: true,
          completedAt: true,
          dailyDate: true,
        },
      }),
      this.prismaService.streakFreezeUsage.findMany({
        where: { userId: survivorUserId },
        select: { coveredFrom: true, coveredTo: true },
      }),
      this.prismaService.stats.findUniqueOrThrow({
        where: {
          userId_mode: { userId: survivorUserId, mode: GameMode.DAILY },
        },
      }),
      this.userPreferencesRepository.findByUserId(survivorUserId),
    ]);

    const tally = tallyDaily(
      games.map((game) => {
        const won = game.status === GameStatus.WON;
        return {
          won,
          lastGameRound: distributionIndex(won, game.currentRound),
          completedAt: game.completedAt!,
          dailyDate: game.dailyDate,
        };
      }),
      freezes,
      isTimezone(timezone) ? timezone : 'UTC',
    );

    await this.prismaService.stats.update({
      where: { userId_mode: { userId: survivorUserId, mode: GameMode.DAILY } },
      data: {
        currentStreak: tally.current,
        lastWinDate: tally.lastWinDate,
        // Never down: a record can be older than the games that are left.
        bestStreak: Math.max(stats.bestStreak, tally.best),
      },
    });
  }

  /**
   * One daily per player per date: @@unique([userId, dailyDate]). Where both
   * played the same one, a finished game keeps the date over an open one, and
   * otherwise the survivor's does. The other stays in the history without it,
   * and is closed if it was open: finishing it later would count a second game
   * for a date that already has one.
   */
  private async releaseSharedDailies(
    sourceUserId: string,
    survivorUserId: string,
  ): Promise<void> {
    const sourceDailies = await this.prismaService.gameSession.findMany({
      where: { userId: sourceUserId, dailyDate: { not: null } },
      select: { id: true, dailyDate: true, status: true },
    });
    if (sourceDailies.length === 0) return;

    const survivorDailies = await this.prismaService.gameSession.findMany({
      where: {
        userId: survivorUserId,
        dailyDate: { in: sourceDailies.map((game) => game.dailyDate!) },
      },
      select: { id: true, dailyDate: true, status: true },
    });

    for (const mine of survivorDailies) {
      const theirs = sourceDailies.find(
        (game) => game.dailyDate!.getTime() === mine.dailyDate!.getTime(),
      )!;
      const loser =
        mine.status === GameStatus.PLAYING &&
        theirs.status !== GameStatus.PLAYING
          ? mine
          : theirs;

      await this.prismaService.gameSession.update({
        where: { id: loser.id },
        data: {
          dailyDate: null,
          ...(loser.status === GameStatus.PLAYING && {
            status: GameStatus.ABANDONED,
          }),
        },
      });
    }
  }

  /** A player cannot be in a room twice: @@unique([roomId, userId]). */
  private async mergeRoomPlayers(
    sourceUserId: string,
    survivorUserId: string,
  ): Promise<void> {
    const [sourceRows, survivorRows] = await Promise.all([
      this.prismaService.roomPlayer.findMany({
        where: { userId: sourceUserId },
      }),
      this.prismaService.roomPlayer.findMany({
        where: { userId: survivorUserId },
      }),
    ]);

    const occupied = new Set(survivorRows.map((row) => row.roomId));

    for (const row of sourceRows) {
      if (occupied.has(row.roomId)) {
        await this.prismaService.roomPlayer.delete({ where: { id: row.id } });
        continue;
      }
      await this.prismaService.roomPlayer.update({
        where: { id: row.id },
        data: { userId: survivorUserId },
      });
    }
  }

  /**
   * One session per player per round: @@unique([userId, multiplayerRoomId,
   * trackId]). Where both played in the same room, one of them keeps it whole:
   * the one whose seat mergeRoomPlayers keeps, so the rounds a room lists add
   * up to the score beside them. The other's games stay in the history without
   * a room, and are closed if they were open, as nothing could finish them.
   */
  private async releaseSharedRounds(
    sourceUserId: string,
    survivorUserId: string,
  ): Promise<void> {
    const shared = await this.prismaService.multiplayerRoom.findMany({
      where: {
        AND: [
          { gameSessions: { some: { userId: sourceUserId } } },
          { gameSessions: { some: { userId: survivorUserId } } },
        ],
      },
      select: {
        id: true,
        players: {
          where: { userId: { in: [sourceUserId, survivorUserId] } },
          select: { userId: true },
        },
      },
    });

    for (const room of shared) {
      const seated = room.players.map((player) => player.userId);
      const onlySourceIsSeated =
        seated.includes(sourceUserId) && !seated.includes(survivorUserId);
      const released = {
        userId: onlySourceIsSeated ? survivorUserId : sourceUserId,
        multiplayerRoomId: room.id,
      };

      await this.prismaService.gameSession.updateMany({
        where: { ...released, status: GameStatus.PLAYING },
        data: { status: GameStatus.ABANDONED },
      });
      await this.prismaService.gameSession.updateMany({
        where: released,
        data: { multiplayerRoomId: null },
      });
    }
  }
}

/** Element-wise, over the longer of the two: neither side may be truncated. */
function sumDistributions(a: number[], b: number[]): number[] {
  const length = Math.max(a.length, b.length);
  return Array.from({ length }, (_, i) => (a[i] ?? 0) + (b[i] ?? 0));
}

function laterOf(a: Date | null, b: Date | null): Date | null {
  if (!a) return b;
  if (!b) return a;
  return a > b ? a : b;
}
