import { Injectable } from '@nestjs/common';
import { isDeezerAnswer } from '../../deezer/deezer-api.service';
import { AppLoggerService } from '../../logger/logger.service';
import { DeezerClient } from '../../playlist-import/providers/deezer/client';
import { DeezerMembersService } from '../../playlist-import/providers/deezer/members.service';
import type { DeezerPlaylistTrack } from '../../playlist-import/providers/deezer/types';
import { TrackGroupService } from '../../track-group/services/track-group.service';
import {
  EVENT_FILL_AHEAD_MS,
  EVENT_MIN_FILLED,
  EVENT_SETS,
  type EventSet,
} from '../event.constants';
import { EventSetRepository } from '../repositories/event-set.repository';

@Injectable()
export class EventSetService {
  private readonly logger: AppLoggerService;

  constructor(
    private readonly repository: EventSetRepository,
    private readonly deezer: DeezerClient,
    private readonly deezerMembers: DeezerMembersService,
    private readonly trackGroupService: TrackGroupService,
    appLogger: AppLoggerService,
  ) {
    this.logger = appLogger.child(EventSetService.name);
  }

  /** Fills what is on now or about to be. Past events are left as they ended. */
  async fillCurrent(now = Date.now()): Promise<void> {
    const current = EVENT_SETS.filter(
      ({ startsAt, endsAt }) =>
        startsAt.getTime() - EVENT_FILL_AHEAD_MS <= now &&
        endsAt.getTime() > now,
    );

    const failed: string[] = [];
    for (const event of current) {
      try {
        await this.fill(event);
      } catch (error) {
        this.logger.warn(
          `Fill failed for ${event.slug}: ${(error as Error).message}`,
        );
        failed.push(event.slug);
      }
    }

    // Throwing is what engages the queue's backoff.
    if (failed.length) {
      throw new Error(`Event sets not filled: ${failed.join(', ')}`);
    }
  }

  private async fill(event: EventSet): Promise<void> {
    // Written every time, so moved dates or a new cover arrive with a release.
    const { id, trackCount } = await this.repository.upsert(event);
    const enough = event.songs.length * EVENT_MIN_FILLED;
    if (trackCount >= enough) {
      return;
    }

    const tracks: DeezerPlaylistTrack[] = [];
    for (const [deezerId, year, label] of event.songs) {
      const track = await this.deezer.track(deezerId);
      if (track.ok) {
        // An old song is often on a much later album, and the year is a hint.
        tracks.push({ ...track.body, release_date: `${year}` });
      } else if (isDeezerAnswer(track)) {
        this.logger.warn(`${event.slug}: Deezer no longer has ${label}`);
      } else {
        throw new Error(`Deezer did not answer for ${label}`);
      }
    }

    const members = await this.deezerMembers.resolve(tracks);
    if (members.length < enough) {
      throw new Error(
        `only ${members.length} of ${event.songs.length} songs can be played`,
      );
    }
    await this.trackGroupService.replaceMembers(id, members);
    this.logger.log(`${event.slug}: ${members.length} songs`);
  }
}
