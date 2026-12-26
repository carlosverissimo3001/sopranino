import { Injectable } from '@nestjs/common';
import {
  DeezerApiService,
  isDeezerAnswer,
  type DeezerResult,
} from '../../../deezer/deezer-api.service';
import type { DeezerPlaylist, DeezerPlaylistTrack } from './types';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

@Injectable()
export class DeezerClient {
  constructor(private readonly api: DeezerApiService) {}

  /** Tries again while Deezer is throttling or silent; an answer is final. */
  async get<T>(
    path: string,
    { attempts = 4, background = true } = {},
  ): Promise<DeezerResult<T>> {
    let result: DeezerResult<T> = { ok: false };
    for (let attempt = 0; attempt < attempts; attempt++) {
      if (attempt > 0) {
        await sleep(1000 * attempt);
      }
      result = await this.api.get<T>(path, { timeoutMs: 10_000, background });
      if (isDeezerAnswer(result)) {
        return result;
      }
    }
    return result;
  }

  async playlist(id: string): Promise<DeezerResult<DeezerPlaylist>> {
    // Read while a player waits to hear whether their link works.
    return this.get<DeezerPlaylist>(`/playlist/${id}`, { background: false });
  }

  async playlistTracks(
    id: string,
    max: number,
  ): Promise<DeezerResult<DeezerPlaylistTrack[]>> {
    const tracks: DeezerPlaylistTrack[] = [];
    const pageSize = Math.min(max, 100);

    while (tracks.length < max) {
      const page = await this.get<{
        data?: DeezerPlaylistTrack[];
        next?: string;
      }>(`/playlist/${id}/tracks?limit=${pageSize}&index=${tracks.length}`);
      if (!page.ok) {
        return page;
      }
      tracks.push(...(page.body.data ?? []));
      if (!page.body.next || !page.body.data?.length) {
        break;
      }
    }

    return { ok: true, body: tracks.slice(0, max) };
  }

  async track(id: number): Promise<DeezerResult<DeezerPlaylistTrack>> {
    return this.get<DeezerPlaylistTrack>(`/track/${id}`);
  }

  /** Absent when Deezer does not say, rather than a guess at it. */
  async releaseYear(trackId: number): Promise<number | undefined> {
    const track = await this.get<{ release_date?: string }>(
      `/track/${trackId}`,
    );
    const year = Number(track.ok && track.body.release_date?.slice(0, 4));
    return year > 1900 ? year : undefined;
  }
}
