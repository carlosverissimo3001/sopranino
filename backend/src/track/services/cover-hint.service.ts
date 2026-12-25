import { Injectable } from '@nestjs/common';
import { RedisService } from '@redis/redis.service';
import sharp from 'sharp';
import { AppLoggerService } from '../../logger/logger.service';
import { coverBlur } from '../utils/cover-blur';

const COVER_HINT_PREFIX = 'track:cover:';
const COVER_HINT_TTL = 7 * 24 * 60 * 60;
/** A round waits this long for its cover, then starts without one. */
const COVER_HINT_TIMEOUT_MS = 1500;

/** Enough for the clearest hint, which is still too blurred to need more. */
const SIZE_PX = 48;

/**
 * The cover as a hint: already blurred for the round, and inside the response.
 * Its address must not reach a player before the round is over, since opening
 * it shows the sleeve, and a sleeve names the album.
 */
@Injectable()
export class CoverHintService {
  private readonly logger: AppLoggerService;

  constructor(
    private readonly redis: RedisService,
    appLogger: AppLoggerService,
  ) {
    this.logger = appLogger.child(CoverHintService.name);
  }

  /** Never throws: a round without its cover can still be played. */
  async forRound(
    track: { id: string; albumImageUrl?: string | null },
    round: number,
  ): Promise<string | undefined> {
    if (!track.albumImageUrl) return undefined;

    try {
      const small = await this.smallCover(track.id, track.albumImageUrl);
      const blurred = await sharp(small)
        // By default sharp cuts a blur's tails off, which leaves a wide one
        // weaker than asked for, and lower quality shows up as blocks.
        .blur({
          sigma: coverBlur(round) * SIZE_PX,
          precision: 'float',
          minAmplitude: 0.01,
        })
        .webp({ quality: 95 })
        .toBuffer();
      return `data:image/webp;base64,${blurred.toString('base64')}`;
    } catch (error) {
      this.logger.warn(
        `No cover hint for ${track.id}: ${(error as Error).message}`,
      );
      return undefined;
    }
  }

  /** Kept small and unblurred, so one download serves every round. */
  private async smallCover(trackId: string, url: string): Promise<Buffer> {
    const key = `${COVER_HINT_PREFIX}${trackId}`;
    const cached = await this.redis.get(key);
    if (cached) return Buffer.from(cached, 'base64');

    const response = await fetch(url, {
      signal: AbortSignal.timeout(COVER_HINT_TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`cover answered ${response.status}`);

    const small = await sharp(Buffer.from(await response.arrayBuffer()))
      .resize(SIZE_PX, SIZE_PX, { fit: 'cover' })
      .webp({ quality: 90 })
      .toBuffer();
    await this.redis.set(key, small.toString('base64'), COVER_HINT_TTL);
    return small;
  }
}
