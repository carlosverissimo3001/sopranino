import type { LinkedSource } from '../links';
import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { PlaylistSource, Prisma } from '@prisma/client';
import { Queue } from 'bullmq';
import { AuthService } from '../../auth/services/auth.service';
import { FILL_PLAYLIST_IMPORT_JOB, PLAYLIST_IMPORT_QUEUE } from '../../consts';
import { AppLoggerService } from '../../logger/logger.service';
import { PoolService } from '../../pool/services/pool.service';
import { RedisService } from '../../redis/redis.service';
import {
  IMPORT_DAILY_LIMIT,
  IMPORT_MAX_TRACKS,
  IMPORT_READ_TIMEOUT_MS,
  IMPORT_QUEUE_CEILING,
  IMPORT_REFRESH_AFTER_MS,
} from '../consts';
import { inWords } from '../utils/wait.utils';
import { ImportQuotaService } from './import-quota.service';
import { ImportPlaylistControllerDto } from '../dto/import-playlist-controller.dto';
import { ImportQuotaDto } from '../dto/import-quota.dto';
import { ImportedSetDto } from '../dto/imported-set.dto';
import {
  PlaylistImportRepository,
  type ImportedGroup,
} from '../repositories/playlist-import.repository';
import {
  PLAYLIST_PROVIDERS,
  PlaylistUnavailableError,
  type PlaylistInfo,
  type PlaylistProvider,
} from '../providers/playlist-provider';
import { TrackGroupService } from '../../track-group/services/track-group.service';
import type { SetMemberDto } from '../../track-group/dto/set-member.dto';
import { Transactional } from '@transaction/transactional.decorator';

const EXTERNAL_URLS: Record<LinkedSource, (id: string) => string> = {
  [PlaylistSource.DEEZER]: (id) => `https://www.deezer.com/playlist/${id}`,
};

@Injectable()
export class PlaylistImportService {
  private readonly logger: AppLoggerService;
  private readonly providers: Map<PlaylistSource, PlaylistProvider>;

  constructor(
    private readonly repository: PlaylistImportRepository,
    private readonly authService: AuthService,
    private readonly poolService: PoolService,
    private readonly trackGroupService: TrackGroupService,
    private readonly redis: RedisService,
    private readonly quota: ImportQuotaService,
    @InjectQueue(PLAYLIST_IMPORT_QUEUE) private readonly queue: Queue,
    @Inject(PLAYLIST_PROVIDERS) providers: PlaylistProvider[],
    appLogger: AppLoggerService,
  ) {
    this.logger = appLogger.child(PlaylistImportService.name);
    this.providers = new Map(
      providers.map((provider) => [provider.source, provider]),
    );
  }

  async import(
    sessionId: string,
    { source, link, origin }: ImportPlaylistControllerDto,
  ): Promise<ImportedSetDto> {
    const user = await this.authService.getUserBySessionId(sessionId);
    const provider = this.providers.get(source);
    if (!provider) {
      throw new UnprocessableEntityException(
        'Only Deezer playlists can be imported',
      );
    }

    const externalId = await provider.resolveId(link);
    if (!externalId) {
      throw new BadRequestException('That is not a Deezer playlist link');
    }

    // Someone already brought it in: joining costs the service nothing.
    const existing = await this.repository.findByExternal(source, externalId);
    if (existing) {
      await this.repository.addMember(user.id, existing.id, origin);
      await this.enqueueIfDue(existing);
      return this.toDto(existing, { origin });
    }

    const waiting = await this.queue.getWaitingCount();
    if (waiting >= IMPORT_QUEUE_CEILING) {
      throw new ServiceUnavailableException(
        'Too many playlists are being imported right now. Try again in a few minutes.',
      );
    }

    const info = await this.readInfo(provider, externalId);
    if (info.trackCount > IMPORT_MAX_TRACKS) {
      throw new BadRequestException(
        `That playlist has ${info.trackCount} songs; the most we can import is ${IMPORT_MAX_TRACKS}`,
      );
    }

    // Claimed last, so a bad link or a private playlist does not spend a read.
    const refused = await this.quota.claimDay(user.id);
    if (refused !== null) {
      throw new HttpException(
        `That is today's ${IMPORT_DAILY_LIMIT} playlist reads. More ${inWords(refused)}. Playlists someone else already imported can still be added.`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    let group: ImportedGroup;
    try {
      group = await this.repository.create({
        userId: user.id,
        source,
        externalId,
        name: info.title,
        imageUrl: info.imageUrl,
        origin,
      });
    } catch (err) {
      await this.quota.refundDay(user.id);
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        const raced = await this.repository.findByExternal(source, externalId);
        if (raced) {
          await this.repository.addMember(user.id, raced.id, origin);
          return this.toDto(raced, { origin });
        }
      }
      throw err;
    }

    await this.enqueueFill(group.id);
    return this.toDto(group, { origin });
  }

  async list(sessionId: string): Promise<ImportedSetDto[]> {
    const user = await this.authService.getUserBySessionId(sessionId);
    const groups = await this.repository.listForUser(user.id);

    // Refreshed when looked at rather than on a timer: a playlist nobody opens
    // costs nothing.
    await Promise.all(groups.map((group) => this.enqueueIfDue(group)));

    return groups.map((group) =>
      this.toDto(group, {
        origin: group.origin ?? undefined,
        addedAt: group.addedAt,
      }),
    );
  }

  async quotaFor(sessionId: string): Promise<ImportQuotaDto> {
    const user = await this.authService.getUserBySessionId(sessionId);
    return this.quota.dayLeft(user.id);
  }

  /** A read the player asked for, on their own quota. */
  async refresh(
    sessionId: string,
    trackGroupId: string,
  ): Promise<ImportedSetDto> {
    const user = await this.authService.getUserBySessionId(sessionId);
    const membership = await this.repository.findMembership(
      user.id,
      trackGroupId,
    );
    const group = await this.repository.findById(trackGroupId);
    if (!membership || !group?.import) {
      throw new NotFoundException(`No import ${trackGroupId}`);
    }

    const waiting = await this.quota.claimRefresh(user.id, trackGroupId);
    if (waiting !== null) {
      throw new HttpException(
        `Already refreshed. You can refresh this playlist again ${inWords(waiting)}.`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const refused = await this.quota.claimDay(user.id);
    if (refused !== null) {
      await this.quota.releaseRefresh(user.id, trackGroupId);
      throw new HttpException(
        `That is today's ${IMPORT_DAILY_LIMIT} playlist reads. More ${inWords(refused)}.`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    await this.enqueueFill(trackGroupId);
    return this.toDto(group, {
      origin: membership.origin ?? undefined,
      addedAt: membership.createdAt,
    });
  }

  /** The set goes with its last member; past games keep their tracks. */
  @Transactional()
  async leave(sessionId: string, trackGroupId: string): Promise<void> {
    const user = await this.authService.getUserBySessionId(sessionId);
    if (!(await this.repository.removeMember(user.id, trackGroupId))) {
      throw new NotFoundException(`No import ${trackGroupId}`);
    }
    if ((await this.repository.countMembers(trackGroupId)) === 0) {
      await this.repository.delete(trackGroupId);
      this.poolService.forget(trackGroupId);
    }
  }

  async fill(trackGroupId: string): Promise<void> {
    const group = await this.repository.findById(trackGroupId);
    if (!group?.import) {
      return;
    }
    const { source, externalId, checksum, refreshedAt } = group.import;
    const provider = this.providers.get(source);
    if (!provider) {
      this.logger.warn(`No provider for ${source}; leaving ${trackGroupId}`);
      return;
    }

    try {
      const info = await provider.info(externalId);
      if (refreshedAt && info.checksum && info.checksum === checksum) {
        await this.repository.markFresh(trackGroupId);
        return;
      }

      const members = await provider.members(externalId, IMPORT_MAX_TRACKS);
      await this.store(trackGroupId, info, members);
    } catch (err) {
      if (err instanceof PlaylistUnavailableError) {
        await this.repository.markStale(trackGroupId);
        return;
      }
      throw err;
    }
  }

  @Transactional({ timeout: 60_000 })
  private async store(
    trackGroupId: string,
    info: PlaylistInfo,
    members: SetMemberDto[],
  ): Promise<void> {
    await this.trackGroupService.replaceMembers(trackGroupId, members);
    await this.repository.updateAfterFill(trackGroupId, {
      name: info.title,
      imageUrl: info.imageUrl,
      checksum: info.checksum,
    });
  }

  private async readInfo(provider: PlaylistProvider, externalId: string) {
    try {
      return await provider.info(externalId);
    } catch (err) {
      if (err instanceof PlaylistUnavailableError) {
        throw new NotFoundException(
          'That playlist is private or no longer exists',
        );
      }
      throw err;
    }
  }

  /**
   * Reads a set again when its last read is old, or when its first one never
   * finished: that job is gone after its last attempt, and nothing else would
   * ever fill the set. A read that keeps failing is tried again once per
   * timeout, not once per look.
   */
  private async enqueueIfDue(group: ImportedGroup): Promise<void> {
    const now = Date.now();
    const refreshedBefore = new Date(now - IMPORT_REFRESH_AFTER_MS);
    const startedBefore = new Date(now - IMPORT_READ_TIMEOUT_MS);

    const { refreshedAt, refreshingSince } = group.import!;
    if (
      (refreshedAt && refreshedAt >= refreshedBefore) ||
      (refreshingSince && refreshingSince >= startedBefore)
    ) {
      return;
    }

    // Everyone looking at the set saw the same dates; the claim lets one in.
    if (
      await this.repository.claimRead(group.id, {
        refreshedBefore,
        startedBefore,
      })
    ) {
      await this.addFill(group.id);
    }
  }

  private async enqueueFill(trackGroupId: string): Promise<void> {
    await this.repository.markRefreshing(trackGroupId);
    await this.addFill(trackGroupId);
  }

  private async addFill(trackGroupId: string): Promise<void> {
    // One job per set at a time; removed when done, or the id would block the
    // next refresh for as long as finished jobs are kept.
    await this.queue.add(
      FILL_PLAYLIST_IMPORT_JOB,
      { trackGroupId },
      {
        jobId: `fill-${trackGroupId}`,
        removeOnComplete: true,
        removeOnFail: true,
      },
    );
  }

  private toDto(
    group: ImportedGroup,
    membership: { origin?: PlaylistSource; addedAt?: Date } = {},
  ): ImportedSetDto {
    const imported = group.import!;
    return {
      id: group.id,
      type: group.type,
      name: group.name,
      slug: group.slug,
      trackCount: group._count.tracks,
      imageUrl: group.imageUrl ?? undefined,
      source: imported.source,
      externalUrl: EXTERNAL_URLS[imported.source as LinkedSource]?.(
        imported.externalId,
      ),
      pending: !imported.refreshedAt,
      refreshing:
        !!imported.refreshingSince &&
        Date.now() - imported.refreshingSince.getTime() <
          IMPORT_READ_TIMEOUT_MS,
      staleSince: imported.staleSince ?? undefined,
      refreshedAt: imported.refreshedAt ?? undefined,
      origin: membership.origin,
      addedAt: membership.addedAt,
    };
  }
}
