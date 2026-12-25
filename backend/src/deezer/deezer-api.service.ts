import { Injectable } from '@nestjs/common';
import { RedisService } from '@redis/redis.service';
import { AppLoggerService } from '../logger/logger.service';
import {
  DEEZER_API,
  DEEZER_BACKGROUND_LIMIT,
  DEEZER_BACKGROUND_MAX_WAIT_MS,
  DEEZER_CALLS_KEY,
  DEEZER_FAILURES_TO_PAUSE,
  DEEZER_MAX_WAIT_MS,
  DEEZER_PAUSE_MS,
  DEEZER_QUOTA_ERROR,
  DEEZER_WINDOW_LIMIT,
  DEEZER_WINDOW_MS,
} from './consts';

/** A code is Deezer's own answer; none means it could not be asked. */
export type DeezerResult<T> =
  | { ok: true; body: T }
  | { ok: false; code?: number };

export interface DeezerRequest {
  timeoutMs: number;
  /** Work no player is waiting on: it takes a smaller share and queues longer. */
  background?: boolean;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Whether a failure says something about the thing asked for. Throttling and
 * silence say nothing, so nothing may be concluded, or cached, from them.
 */
export function isDeezerAnswer<T>(result: DeezerResult<T>): boolean {
  return (
    result.ok ||
    (result.code !== undefined && result.code !== DEEZER_QUOTA_ERROR)
  );
}

/**
 * The one way to Deezer's API. The quota is per address, so players, search and
 * imports all spend from the same one and have to be counted together.
 */
@Injectable()
export class DeezerApiService {
  private readonly logger: AppLoggerService;
  private failures = 0;
  private pausedUntil = 0;

  constructor(
    private readonly redis: RedisService,
    appLogger: AppLoggerService,
  ) {
    this.logger = appLogger.child(DeezerApiService.name);
  }

  /** Never throws: a caller always has something to fall back to. */
  async get<T>(
    path: string,
    { timeoutMs, background = false }: DeezerRequest,
  ): Promise<DeezerResult<T>> {
    const pauseLeft = this.pausedUntil - Date.now();
    if (pauseLeft > 0) {
      if (!background) {
        return { ok: false };
      }
      await sleep(pauseLeft);
    }
    if (!(await this.takeTurn(background))) {
      return { ok: false };
    }

    const result = await this.request<T>(path, timeoutMs);
    this.watch(result);
    return result;
  }

  private async request<T>(
    path: string,
    timeoutMs: number,
  ): Promise<DeezerResult<T>> {
    try {
      const response = await fetch(`${DEEZER_API}${path}`, {
        headers: { 'Accept-Language': 'en' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok) {
        return { ok: false };
      }
      const body = (await response.json()) as T & { error?: { code?: number } };
      // An empty error object has been seen on a good answer.
      if (body?.error && Object.keys(body.error).length > 0) {
        return { ok: false, code: body.error.code };
      }
      return { ok: true, body };
    } catch (error) {
      this.logger.warn(`Deezer ${path}: ${(error as Error).message}`);
      return { ok: false };
    }
  }

  /** Waits for room in the shared quota, or gives up when it is too far off. */
  private async takeTurn(background: boolean): Promise<boolean> {
    const limit = background ? DEEZER_BACKGROUND_LIMIT : DEEZER_WINDOW_LIMIT;
    const deadline =
      Date.now() +
      (background ? DEEZER_BACKGROUND_MAX_WAIT_MS : DEEZER_MAX_WAIT_MS);

    for (;;) {
      let waitMs: number;
      try {
        waitMs = await this.redis.takeSlot(
          DEEZER_CALLS_KEY,
          limit,
          DEEZER_WINDOW_MS,
        );
      } catch {
        // Counting is a courtesy to Deezer, and not worth a player's round.
        return true;
      }
      if (waitMs === 0) {
        return true;
      }
      if (Date.now() + waitMs > deadline) {
        return false;
      }
      await sleep(waitMs);
    }
  }

  /**
   * When Deezer stops answering, every pick would otherwise spend its whole
   * timeout finding that out. A pause fails them at once, so they move on to
   * iTunes, and the first call after it decides whether to pause again.
   */
  private watch<T>(result: DeezerResult<T>): void {
    if (isDeezerAnswer(result)) {
      this.failures = 0;
      return;
    }
    this.failures++;
    if (this.failures >= DEEZER_FAILURES_TO_PAUSE) {
      this.failures = DEEZER_FAILURES_TO_PAUSE - 1;
      this.pausedUntil = Date.now() + DEEZER_PAUSE_MS;
      this.logger.error(
        `Deezer is not answering, leaving it alone for ${DEEZER_PAUSE_MS / 1000}s`,
      );
    }
  }
}
