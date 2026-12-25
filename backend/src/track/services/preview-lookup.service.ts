import { Injectable } from '@nestjs/common';
import { RedisService } from '@redis/redis.service';
import {
  DeezerApiService,
  isDeezerAnswer,
} from '../../deezer/deezer-api.service';
import { AppLoggerService } from '../../logger/logger.service';
import { isSameTrack } from './preview-match';
import {
  ITUNES_SEARCH_URL,
  PREVIEW_CACHE_PREFIX,
  PREVIEW_CACHE_TTL_SECONDS,
  PREVIEW_LINK_MIN_LEFT_SECONDS,
  PREVIEW_LINK_PREFIX,
  PREVIEW_LOOKUP_TIMEOUT_MS,
  PREVIEW_NOT_FOUND,
  PREVIEW_NOT_FOUND_TTL_SECONDS,
  PREVIEW_STAND_IN_PREFIX,
  PREVIEW_STAND_IN_TTL_SECONDS,
} from '../consts';

export interface PreviewQuery {
  title: string;
  artist: string;
  isrc?: string;
}

interface ItunesResult {
  trackName?: string;
  artistName?: string;
  previewUrl?: string;
}

interface DeezerTrack {
  id?: number;
  title?: string;
  artist?: { name?: string };
  preview?: string;
  isrc?: string;
  link?: string;
  release_date?: string;
  album?: {
    title?: string;
    cover_xl?: string;
    cover_big?: string;
    link?: string;
  };
}

type Source = 'isrc' | 'itunes' | 'deezer';

/**
 * What we cache instead of the URL itself. Deezer signs its preview links with
 * a ~15 minute expiry, so only its track id is worth keeping.
 */
export interface PreviewRef {
  source: Source;
  value: string;
}

const DEEZER_SOURCES: Source[] = ['isrc', 'deezer'];

export function serializeRef(ref: PreviewRef): string {
  return `${ref.source}|${ref.value}`;
}

export function parseRef(raw: string): PreviewRef | null {
  const separator = raw.indexOf('|');
  if (separator < 0) {
    return null;
  }
  const source = raw.slice(0, separator) as Source;
  const value = raw.slice(separator + 1);
  return value ? { source, value } : null;
}

/** A source that could not be asked, as opposed to one that has no such song. */
class SourceUnavailable extends Error {}

/** When a signed link stops working, in seconds since the epoch. */
function linkExpiry(url: string): number | null {
  const match = /exp=(\d+)/.exec(url);
  return match ? Number(match[1]) : null;
}

@Injectable()
export class PreviewLookupService {
  private readonly logger: AppLoggerService;
  /** Links being fetched now, so a crowd on one song makes one call. */
  private readonly minting = new Map<string, Promise<string | null>>();
  private readonly standingIn = new Map<string, Promise<string | null>>();

  constructor(
    private readonly redis: RedisService,
    private readonly deezer: DeezerApiService,
    appLogger: AppLoggerService,
  ) {
    this.logger = appLogger.child(PreviewLookupService.name);
  }

  async getPreviewUrl(
    trackId: string,
    query: PreviewQuery,
  ): Promise<string | null> {
    const ref = await this.getPreviewRef(trackId, query);
    return ref ? this.mint(ref) : null;
  }

  /**
   * A link that plays now. When Deezer gives none for its own song, iTunes's
   * clip of the same one stands in, and goes on doing so for a while.
   */
  async playableLink(
    trackId: string,
    ref: PreviewRef,
    query: PreviewQuery,
  ): Promise<string | null> {
    if (!DEEZER_SOURCES.includes(ref.source)) {
      return ref.value;
    }
    const standIn = await this.redis.get(
      `${PREVIEW_STAND_IN_PREFIX}${trackId}`,
    );
    if (standIn && standIn !== PREVIEW_NOT_FOUND) {
      return standIn;
    }
    const minted = await this.mint(ref);
    if (minted || standIn) {
      return minted;
    }

    const underway = this.standingIn.get(trackId);
    if (underway) {
      return underway;
    }
    const found = this.findStandIn(trackId, query).finally(() =>
      this.standingIn.delete(trackId),
    );
    this.standingIn.set(trackId, found);
    return found;
  }

  private async findStandIn(
    trackId: string,
    query: PreviewQuery,
  ): Promise<string | null> {
    try {
      const url = await this.fromItunes(query);
      this.logger.warn(
        `No Deezer link for ${trackId}, ${url ? 'playing the iTunes clip' : 'and iTunes does not have the song'}`,
      );
      await this.redis.set(
        `${PREVIEW_STAND_IN_PREFIX}${trackId}`,
        url ?? PREVIEW_NOT_FOUND,
        url ? PREVIEW_STAND_IN_TTL_SECONDS : PREVIEW_NOT_FOUND_TTL_SECONDS,
      );
      return url;
    } catch (error) {
      this.logger.warn(
        `No Deezer link for ${trackId}, and iTunes could not be asked: ${(error as Error).message}`,
      );
      return null;
    }
  }

  /** Resolves a playable URL from a ref, re-minting the ones that expire. */
  async mint(ref: PreviewRef): Promise<string | null> {
    if (!DEEZER_SOURCES.includes(ref.source)) {
      return ref.value;
    }
    const underway = this.minting.get(ref.value);
    if (underway) {
      return underway;
    }
    const minted = this.mintDeezer(ref.value).finally(() =>
      this.minting.delete(ref.value),
    );
    this.minting.set(ref.value, minted);
    return minted;
  }

  private async mintDeezer(deezerId: string): Promise<string | null> {
    const shared = await this.redis.get(`${PREVIEW_LINK_PREFIX}${deezerId}`);
    if (shared) {
      return shared;
    }
    const track = await this.fromDeezer<DeezerTrack>(
      `/track/${encodeURIComponent(deezerId)}`,
    ).catch(() => null);
    if (!track?.preview) {
      return null;
    }
    await this.shareLink(deezerId, track.preview);
    return track.preview;
  }

  private async shareLink(deezerId: string, url: string): Promise<void> {
    const expiry = linkExpiry(url);
    const shareFor =
      expiry &&
      expiry - Math.ceil(Date.now() / 1000) - PREVIEW_LINK_MIN_LEFT_SECONDS;
    if (shareFor && shareFor > 0) {
      await this.redis.set(`${PREVIEW_LINK_PREFIX}${deezerId}`, url, shareFor);
    }
  }

  async getPreviewRef(
    trackId: string,
    query: PreviewQuery,
  ): Promise<PreviewRef | null> {
    const cacheKey = `${PREVIEW_CACHE_PREFIX}${trackId}`;
    const cached = await this.redis.get(cacheKey);
    if (cached !== null) {
      return cached === PREVIEW_NOT_FOUND ? null : parseRef(cached);
    }

    const { found, everyoneAnswered } = await this.lookup(trackId, query);

    if (found) {
      await this.redis.set(
        cacheKey,
        serializeRef(found),
        PREVIEW_CACHE_TTL_SECONDS,
      );
      return found;
    }

    // A day without audio is right for a song nobody has, and wrong for one
    // that was looked up while a source was throttling or down.
    if (everyoneAnswered) {
      await this.redis.set(
        cacheKey,
        PREVIEW_NOT_FOUND,
        PREVIEW_NOT_FOUND_TTL_SECONDS,
      );
    }
    return null;
  }

  private async lookup(
    trackId: string,
    query: PreviewQuery,
  ): Promise<{ found: PreviewRef | null; everyoneAnswered: boolean }> {
    let everyoneAnswered = true;
    const attempts: [Source, () => Promise<string | null>][] = [
      ['isrc', () => this.fromDeezerIsrc(query.isrc)],
      ['itunes', () => this.fromItunes(query)],
      ['deezer', () => this.fromDeezerSearch(query)],
    ];

    for (const [source, attempt] of attempts) {
      try {
        const value = await attempt();
        if (value) {
          return { found: { source, value }, everyoneAnswered };
        }
      } catch (error) {
        everyoneAnswered = false;
        this.logger.warn(
          `${source} preview lookup failed for ${trackId}: ${(error as Error).message}`,
        );
      }
    }
    return { found: null, everyoneAnswered };
  }

  private async fromDeezerIsrc(isrc?: string): Promise<string | null> {
    if (!isrc) {
      return null;
    }
    const track = await this.fromDeezer<DeezerTrack>(
      `/track/isrc:${encodeURIComponent(isrc)}`,
    );
    if (!track?.preview || !track.id) {
      return null;
    }
    // The answer carries a fresh link, which saves the call for one.
    await this.shareLink(String(track.id), track.preview);
    return String(track.id);
  }

  private async fromItunes(query: PreviewQuery): Promise<string | null> {
    const params = new URLSearchParams({
      term: `${query.artist} ${query.title}`,
      media: 'music',
      entity: 'song',
      limit: '5',
    });
    const body = await this.fromItunesSearch(params);
    const hit = (body.results ?? []).find(
      (result) =>
        result.previewUrl &&
        isSameTrack(
          { title: result.trackName ?? '', artist: result.artistName ?? '' },
          query,
        ),
    );
    return hit?.previewUrl ?? null;
  }

  private async fromDeezerSearch(query: PreviewQuery): Promise<string | null> {
    const params = new URLSearchParams({
      q: `artist:"${query.artist}" track:"${query.title}"`,
      limit: '5',
    });
    const body = await this.fromDeezer<{ data?: DeezerTrack[] }>(
      `/search?${params}`,
    );
    const hit = (body?.data ?? []).find(
      (track) =>
        track.preview &&
        track.id &&
        isSameTrack(
          { title: track.title ?? '', artist: track.artist?.name ?? '' },
          query,
        ),
    );
    if (!hit?.preview || !hit.id) {
      return null;
    }
    await this.shareLink(String(hit.id), hit.preview);
    return String(hit.id);
  }

  /** Null when Deezer has no such thing; throws when it could not be asked. */
  private async fromDeezer<T>(path: string): Promise<T | null> {
    const result = await this.deezer.get<T>(path, {
      timeoutMs: PREVIEW_LOOKUP_TIMEOUT_MS,
    });
    if (result.ok) {
      return result.body;
    }
    if (isDeezerAnswer(result)) {
      return null;
    }
    throw new SourceUnavailable('Deezer is throttling or not answering');
  }

  private async fromItunesSearch(
    params: URLSearchParams,
  ): Promise<{ results?: ItunesResult[] }> {
    const response = await fetch(`${ITUNES_SEARCH_URL}?${params}`, {
      signal: AbortSignal.timeout(PREVIEW_LOOKUP_TIMEOUT_MS),
    });
    // A search with no hits is a 200, so anything else is iTunes throttling.
    if (!response.ok) {
      throw new SourceUnavailable(`iTunes answered ${response.status}`);
    }
    // iTunes serves its JSON as text/javascript.
    return JSON.parse(await response.text()) as { results?: ItunesResult[] };
  }
}
