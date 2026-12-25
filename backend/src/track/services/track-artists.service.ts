import { Injectable } from '@nestjs/common';
import { RedisService } from '@redis/redis.service';
import { DeezerApiService } from '../../deezer/deezer-api.service';
import {
  TRACK_ARTISTS_PREFIX,
  TRACK_ARTISTS_TIMEOUT_MS,
  TRACK_ARTISTS_TTL,
} from '../../consts';

export interface ArtistLookup {
  id?: string | null;
  isrc?: string | null;
  artistName?: string | null;
}

/**
 * Everybody credited on a recording, not only its main artist: Creepin' is
 * filed under Metro Boomin, and The Weeknd is on it. Deezer's search only
 * returns the main artist, so the rest come from one track lookup, cached for
 * as long as credits reasonably stay the same.
 */
@Injectable()
export class TrackArtistsService {
  constructor(
    private readonly redis: RedisService,
    private readonly deezer: DeezerApiService,
  ) {}

  /**
   * Never throws and never comes back empty: whatever goes wrong, the main
   * artist is still an answer, and scoring falls back to comparing it alone.
   */
  async artistsOf(track: ArtistLookup): Promise<string[]> {
    const fallback = track.artistName ? [track.artistName] : [];
    const path = this.deezerPath(track);
    if (!path) return fallback;

    const cacheKey = `${TRACK_ARTISTS_PREFIX}${path}`;
    const cached = await this.redis.get(cacheKey);
    if (cached) {
      return JSON.parse(cached) as string[];
    }

    const result = await this.deezer.get<{
      artist?: { name?: string };
      contributors?: { name?: string }[];
    }>(`/track/${path}`, { timeoutMs: TRACK_ARTISTS_TIMEOUT_MS });
    if (!result.ok) return fallback;

    const names = [
      result.body.artist?.name,
      ...(result.body.contributors ?? []).map(
        (contributor) => contributor.name,
      ),
    ].filter((name): name is string => !!name);
    const artists = [...new Set([...names, ...fallback])];

    await this.redis.set(cacheKey, JSON.stringify(artists), TRACK_ARTISTS_TTL);
    return artists;
  }

  /** A Deezer id where there is one, else the ISRC, which Deezer also takes. */
  private deezerPath(track: ArtistLookup): string | null {
    const id = track.id?.replace(/^dz:/, '');
    if (id && /^\d+$/.test(id)) return id;
    const isrc = track.isrc?.replace(/[^a-z0-9]/gi, '').toUpperCase();
    return isrc ? `isrc:${isrc}` : null;
  }
}
