import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { PrismaService } from '@prisma/prisma.service';
import { Transactional } from '@transaction/transactional.decorator';
import { AuthService } from '@auth/services/auth.service';
import { GameMode, StreakFreezeUsage } from '@prisma/client';
import { GameStatsEntity } from '../../game/entities/game-stats.entity';
import { GameStatsService } from '../../game/services/game-stats.service';
import { UserPreferencesService } from '../../user-preferences/services/user-preferences.service';
import { StreakStatusDto } from '../dto/streak-status.dto';
import {
  startOfDay,
  differenceInCalendarDays,
  subDays,
  addDays,
} from 'date-fns';
import { TZDate } from '@date-fns/tz';

@Injectable()
export class StreakService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly authService: AuthService,
    private readonly gameStatsService: GameStatsService,
    private readonly userPreferencesService: UserPreferencesService,
  ) {}

  async getStreakStatus(sessionId: string): Promise<StreakStatusDto> {
    const user = await this.authService.getUserBySessionId(sessionId);
    const stats = await this.gameStatsService.getDailyStats(user.id);

    const timezone = await this.userPreferencesService.getUserTimezone(user.id);
    const today = startOfDay(new TZDate(new Date(), timezone));
    const lastWin = stats.lastWinDate
      ? startOfDay(new TZDate(stats.lastWinDate, timezone))
      : null;

    let playedToday = false;
    let gapDays = 0;
    let streakAtRisk = false;

    if (lastWin) {
      const daysDiff = differenceInCalendarDays(today, lastWin);

      if (daysDiff === 0) {
        playedToday = true;
      } else if (daysDiff === 1) {
        // Won yesterday, streak continues if they win today
      } else if (daysDiff > 1) {
        gapDays = daysDiff - 1;
        if (stats.currentStreak > 0) {
          streakAtRisk = true;
        }
      }
    }

    const canSaveStreak =
      streakAtRisk && user.isTrusted && user.streakFreezes >= gapDays;

    return {
      currentStreak: stats.currentStreak,
      bestStreak: stats.bestStreak,
      playedToday,
      streakAtRisk,
      canSaveStreak,
      gapDays,
      freezesAvailable: user.streakFreezes,
      freezeCost: gapDays,
      isTrusted: user.isTrusted,
    };
  }

  /**
   * Returns freeze usages for a user within a date range (for history display)
   */
  async getFreezeUsagesInRange(
    userId: string,
    from: string,
    to: string,
  ): Promise<StreakFreezeUsage[]> {
    const timezone = await this.userPreferencesService.getUserTimezone(userId);
    const fromDate = startOfDay(new TZDate(from, timezone));
    const toDateExclusive = addDays(startOfDay(new TZDate(to, timezone)), 1);

    return this.prisma.streakFreezeUsage.findMany({
      where: {
        userId,
        coveredFrom: { gte: fromDate },
        coveredTo: { lt: toDateExclusive },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async useFreeze(sessionId: string): Promise<StreakStatusDto> {
    // Note: Controller already validates user is trusted via TrustedUserGuard
    const user = await this.authService.getUserBySessionId(sessionId);

    const stats = await this.gameStatsService.getDailyStats(user.id);

    const timezone = await this.userPreferencesService.getUserTimezone(user.id);
    const today = startOfDay(new TZDate(new Date(), timezone));
    const lastWin = stats.lastWinDate
      ? startOfDay(new TZDate(stats.lastWinDate, timezone))
      : null;

    if (!lastWin || stats.currentStreak === 0) {
      throw new BadRequestException('No streak to save');
    }

    const daysDiff = differenceInCalendarDays(today, lastWin);
    if (daysDiff <= 1) {
      throw new BadRequestException('Streak is not at risk');
    }

    const gapDays = daysDiff - 1;
    if (user.streakFreezes < gapDays) {
      throw new BadRequestException(
        `Not enough freezes: need ${gapDays}, have ${user.streakFreezes}`,
      );
    }

    // Bridge the gap: frozen days count as streak days (like Duolingo)
    const yesterday = subDays(today, 1);
    const newStreak = stats.currentStreak + gapDays;
    const newBest = Math.max(stats.bestStreak, newStreak);

    await this.spendFreezes(user.id, gapDays, stats, {
      lastWinDate: yesterday,
      currentStreak: newStreak,
      bestStreak: newBest,
      coveredFrom: addDays(lastWin, 1),
    });

    return this.getStreakStatus(sessionId);
  }

  /**
   * Moves the streak and pays for it, together or not at all. Two requests can
   * both have read the same gap, so the streak only moves if it is still where
   * it was read. The balance alone would not stop the second: a player holding
   * enough for both would pay twice for one gap.
   */
  @Transactional()
  private async spendFreezes(
    userId: string,
    gapDays: number,
    before: GameStatsEntity,
    after: {
      lastWinDate: Date;
      currentStreak: number;
      bestStreak: number;
      coveredFrom: Date;
    },
  ): Promise<void> {
    const { coveredFrom, ...streak } = after;

    const moved = await this.prisma.stats.updateMany({
      where: {
        userId,
        mode: GameMode.DAILY,
        lastWinDate: before.lastWinDate ?? null,
        currentStreak: before.currentStreak,
      },
      data: streak,
    });
    if (moved.count === 0) {
      throw new ConflictException('Your streak has already been updated');
    }

    const paid = await this.prisma.user.updateMany({
      where: { id: userId, streakFreezes: { gte: gapDays } },
      data: { streakFreezes: { decrement: gapDays } },
    });
    if (paid.count === 0) {
      throw new BadRequestException('Not enough freezes');
    }

    await this.prisma.streakFreezeUsage.create({
      data: {
        userId,
        freezesUsed: gapDays,
        gapDays,
        streakAtTime: before.currentStreak,
        coveredFrom,
        coveredTo: streak.lastWinDate,
      },
    });
  }
}
