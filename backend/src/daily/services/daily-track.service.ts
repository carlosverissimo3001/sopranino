import { Injectable, NotFoundException } from '@nestjs/common';
import { FameTier } from '@prisma/client';
import { PoolService } from '../../pool/services/pool.service';
import { TrackService } from '../../track/services/track.service';
import { TrackEntity } from '../../track/entities/track.entity';
import { TrackRepository } from '../../track/repositories/track.repository';
import { AppLoggerService } from '../../logger/logger.service';
import { DailyTrackRepository } from '../repositories/daily-track.repository';
import { RedisService } from '@redis/redis.service';
import { outsideTransaction } from '@transaction/transaction.store';
import { subDays } from 'date-fns';
import {
  DAILY_TRACK_DAYS_AHEAD,
  DAILY_TRACK_EASY_SHARE,
  DAILY_TRACK_EXCLUSION_DAYS,
  DAILY_TRACK_LOCK_KEY,
  DAILY_TRACK_LOCK_MS,
  DAILY_TRACK_LOCK_POLL_MS,
  DAILY_TRACK_LOCK_WAIT_MS,
  DAILY_TRACK_PICK_ATTEMPTS,
} from '../consts';
import { dailyDatesThrough } from '../utils/daily-date';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const dateKey = (day: Date) => day.toISOString().slice(0, 10);

@Injectable()
export class DailyTrackService {
  private readonly logger: AppLoggerService;
  /** Dates being filled now, so a crowd on an empty one waits as one. */
  private readonly filling = new Map<string, Promise<string>>();

  constructor(
    private readonly dailyTrackRepository: DailyTrackRepository,
    private readonly poolService: PoolService,
    private readonly trackService: TrackService,
    private readonly trackRepository: TrackRepository,
    private readonly redis: RedisService,
    appLogger: AppLoggerService,
  ) {
    this.logger = appLogger.child(DailyTrackService.name);
  }

  /**
   * The song for a date, filling it if the job has not. The fill is a
   * fallback, not the plan: it exists so a missed week is a slow first round
   * rather than no daily at all.
   */
  async trackForDay(day: Date): Promise<TrackEntity> {
    const existing = await this.dailyTrackRepository.findTrackIdForDay(day);
    const trackId = existing ?? (await this.fillOnce(day));

    const track = await this.trackRepository.findById(trackId);
    if (!track) {
      throw new NotFoundException(`Daily track ${trackId} is missing`);
    }
    return track;
  }

  /**
   * What the job does: every date anyone is on, and a week more. It stops at
   * the first date it cannot fill, since a source that is down for one is down
   * for the next, and the following run picks up from there.
   */
  async fillAhead(): Promise<void> {
    const empty = await this.dailyTrackRepository.withoutTrack(
      dailyDatesThrough(DAILY_TRACK_DAYS_AHEAD),
    );
    for (const day of empty) {
      try {
        await this.fillOnce(day);
      } catch (err) {
        this.logger.warn(
          `Could not fill the daily for ${dateKey(day)}: ${(err as Error).message}`,
        );
        break;
      }
    }

    // A gap later in the week has days of runs left to close it. One by
    // tomorrow is about to be a player's problem, and somebody has to look.
    const missing = await this.dailyTrackRepository.withoutTrack(
      dailyDatesThrough(1),
    );
    if (missing.length > 0) {
      this.logger.error(
        `DAILY TRACK MISSING for ${missing.map(dateKey).join(', ')}`,
      );
    }
  }

  private fillOnce(day: Date): Promise<string> {
    const key = dateKey(day);
    const underway = this.filling.get(key);
    if (underway) {
      return underway;
    }
    // Others are waiting to read the row, so it cannot sit in the transaction
    // of whichever request happened to come first.
    const filled = outsideTransaction(() => this.fillLocked(day)).finally(() =>
      this.filling.delete(key),
    );
    this.filling.set(key, filled);
    return filled;
  }

  /** Fills a date under the lock, or reads what the holder of it picked. */
  private async fillLocked(day: Date): Promise<string> {
    const deadline = Date.now() + DAILY_TRACK_LOCK_WAIT_MS;

    do {
      const release = await this.redis.tryLock(
        DAILY_TRACK_LOCK_KEY,
        DAILY_TRACK_LOCK_MS,
      );
      try {
        // Read after trying, so a holder that has just finished is not missed.
        const existing = await this.dailyTrackRepository.findTrackIdForDay(day);
        if (existing || release) {
          return existing ?? (await this.fill(day));
        }
      } finally {
        // It lapses anyway, and a player may already have their song.
        await release?.().catch(() => undefined);
      }
      await sleep(DAILY_TRACK_LOCK_POLL_MS);
    } while (Date.now() < deadline);

    return this.fill(day);
  }

  /**
   * Draws from the pool, avoiding the month before and whatever is already
   * picked for later, and only commits a
   * track once its audio has resolved — a dead preview would otherwise become
   * everybody's day.
   */
  private async fill(day: Date): Promise<string> {
    const recent = await this.dailyTrackRepository.trackIdsSince(
      subDays(day, DAILY_TRACK_EXCLUSION_DAYS),
    );
    const tried = [...recent];
    const tier =
      Math.random() < DAILY_TRACK_EASY_SHARE ? FameTier.EASY : FameTier.MEDIUM;

    for (let attempt = 0; attempt < DAILY_TRACK_PICK_ATTEMPTS; attempt++) {
      const track = await this.poolService.pickTrack(tried, undefined, {
        tier,
      });
      try {
        const previewUrl = await this.trackService.resolvePreview(track);
        if (previewUrl) {
          await this.dailyTrackRepository.claimDay(day, track.id);
          this.logger.log(`Daily track for ${dateKey(day)}: ${track.id}`);
          // Re-read: a racing writer may have won, and its answer is the one
          // everyone else will already be playing.
          return (
            (await this.dailyTrackRepository.findTrackIdForDay(day)) ?? track.id
          );
        }
      } catch (err) {
        this.logger.warn(
          `Preview failed for ${track.id}: ${(err as Error).message}`,
        );
      }
      tried.push(track.id);
    }

    throw new NotFoundException(
      'No pool track with preview audio available for the daily.',
    );
  }
}
