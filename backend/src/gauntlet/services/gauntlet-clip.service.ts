import { Injectable } from '@nestjs/common';
import { RedisService } from '@redis/redis.service';
import { AppLoggerService } from '../../logger/logger.service';
import {
  GAUNTLET_CLIP_FETCH_TIMEOUT_MS,
  GAUNTLET_CLIP_PREFIX,
  GAUNTLET_CLIP_TTL_SECONDS,
  GAUNTLET_PREVIEW_HOSTS,
} from '../consts';
import { type Clip, trimClip } from '../utils/trim-clip';

function isPreviewHost(url: string): boolean {
  const { protocol, hostname } = new URL(url);
  return (
    protocol === 'https:' &&
    GAUNTLET_PREVIEW_HOSTS.some((host) => hostname.endsWith(host))
  );
}

/**
 * The seconds of a song a speed run plays, cut on our side. The full preview
 * is in Deezer's public catalogue under the same link, so a player who was
 * handed it could look the song up instead of guessing it.
 */
@Injectable()
export class GauntletClipService {
  private readonly logger: AppLoggerService;

  constructor(
    private readonly redis: RedisService,
    appLogger: AppLoggerService,
  ) {
    this.logger = appLogger.child(GauntletClipService.name);
  }

  /**
   * Cut once and kept for as long as a round could want it, so the player's
   * request does not wait on Deezer. Null when the audio cannot be had.
   */
  async getClip(
    trackId: string,
    seconds: number,
    findPreviewUrl: () => Promise<string | null>,
  ): Promise<Clip | null> {
    const key = `${GAUNTLET_CLIP_PREFIX}${seconds}:${trackId}`;
    const cached = await this.redis.get(key);
    if (cached) {
      const [contentType, audio] = cached.split('|');
      return { contentType, audio: Buffer.from(audio, 'base64') };
    }

    const previewUrl = await findPreviewUrl();
    const clip = previewUrl && (await this.cut(trackId, previewUrl, seconds));
    if (!clip) {
      return null;
    }
    await this.redis.set(
      key,
      `${clip.contentType}|${clip.audio.toString('base64')}`,
      GAUNTLET_CLIP_TTL_SECONDS,
    );
    return clip;
  }

  private async cut(
    trackId: string,
    previewUrl: string,
    seconds: number,
  ): Promise<Clip | null> {
    try {
      if (!isPreviewHost(previewUrl)) {
        throw new Error('not a preview host');
      }
      const response = await fetch(previewUrl, {
        // A redirect could lead anywhere, past the check on the host.
        redirect: 'error',
        signal: AbortSignal.timeout(GAUNTLET_CLIP_FETCH_TIMEOUT_MS),
      });
      if (!response.ok) {
        throw new Error(`the preview answered ${response.status}`);
      }
      const clip = trimClip(Buffer.from(await response.arrayBuffer()), seconds);
      if (!clip) {
        throw new Error('the preview is in a format we cannot cut');
      }
      return clip;
    } catch (error) {
      this.logger.warn(`No clip for ${trackId}: ${(error as Error).message}`);
      return null;
    }
  }
}
