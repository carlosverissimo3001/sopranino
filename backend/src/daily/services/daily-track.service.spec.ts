import { Test, TestingModule } from '@nestjs/testing';
import { NotFoundException } from '@nestjs/common';
import { FameTier } from '@prisma/client';
import { DailyTrackService } from './daily-track.service';
import { DailyTrackRepository } from '../repositories/daily-track.repository';
import { PoolService } from '../../pool/services/pool.service';
import { TrackService } from '../../track/services/track.service';
import { TrackRepository } from '../../track/repositories/track.repository';
import { RedisService } from '@redis/redis.service';
import { AppLoggerService } from '../../logger/logger.service';
import { TrackEntity } from '../../track/entities/track.entity';
import {
  DAILY_TRACK_EXCLUSION_DAYS,
  DAILY_TRACK_LOCK_POLL_MS,
  DAILY_TRACK_LOCK_WAIT_MS,
  DAILY_TRACK_PICK_ATTEMPTS,
} from '../consts';

const track = (id: string) => ({ id, name: id }) as TrackEntity;

describe('DailyTrackService', () => {
  let service: DailyTrackService;

  const repository = {
    findTrackIdForDay: jest.fn(),
    trackIdsSince: jest.fn(),
    claimDay: jest.fn(),
    withoutTrack: jest.fn(),
  };
  const release = jest.fn();
  const redis = { tryLock: jest.fn() };
  const logger = { log: jest.fn(), warn: jest.fn(), error: jest.fn() };
  const poolService = { pickTrack: jest.fn() };
  const trackService = { resolvePreview: jest.fn() };
  const trackRepository = { findById: jest.fn() };

  beforeEach(async () => {
    jest.resetAllMocks();
    release.mockResolvedValue(undefined);
    redis.tryLock.mockResolvedValue(release);
    repository.trackIdsSince.mockResolvedValue([]);
    trackRepository.findById.mockImplementation((id: string) =>
      Promise.resolve(track(id)),
    );

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        DailyTrackService,
        { provide: DailyTrackRepository, useValue: repository },
        { provide: PoolService, useValue: poolService },
        { provide: TrackService, useValue: trackService },
        { provide: TrackRepository, useValue: trackRepository },
        { provide: RedisService, useValue: redis },
        { provide: AppLoggerService, useValue: { child: () => logger } },
      ],
    }).compile();

    service = module.get(DailyTrackService);
  });

  const day = new Date(Date.UTC(2026, 7, 26));

  describe('trackForDay', () => {
    it('gives everyone the track the day already has', async () => {
      repository.findTrackIdForDay.mockResolvedValue('dz:1');

      const result = await service.trackForDay(day);

      expect(result.id).toBe('dz:1');
      // Nothing was drawn: a day that is already decided stays decided.
      expect(poolService.pickTrack).not.toHaveBeenCalled();
    });

    it('fills a day the job never got to, rather than failing', async () => {
      repository.findTrackIdForDay
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(null)
        .mockResolvedValue('dz:2');
      poolService.pickTrack.mockResolvedValue(track('dz:2'));
      trackService.resolvePreview.mockResolvedValue('https://audio');

      const result = await service.trackForDay(day);

      expect(result.id).toBe('dz:2');
      expect(repository.claimDay).toHaveBeenCalledWith(day, 'dz:2');
    });

    it('keeps the day a writer that got there first won', async () => {
      // Two instances fill the same empty day; the row is the primary key, so
      // the loser has to play the winner's song, not its own.
      repository.findTrackIdForDay
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(null)
        .mockResolvedValue('dz:winner');
      poolService.pickTrack.mockResolvedValue(track('dz:loser'));
      trackService.resolvePreview.mockResolvedValue('https://audio');

      const result = await service.trackForDay(day);

      expect(result.id).toBe('dz:winner');
    });

    it('will not commit a track whose audio does not resolve', async () => {
      repository.findTrackIdForDay
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(null)
        .mockResolvedValue('dz:playable');
      poolService.pickTrack
        .mockResolvedValueOnce(track('dz:silent'))
        .mockResolvedValue(track('dz:playable'));
      trackService.resolvePreview
        .mockResolvedValueOnce(null)
        .mockResolvedValue('https://audio');

      await service.trackForDay(day);

      expect(repository.claimDay).toHaveBeenCalledTimes(1);
      expect(repository.claimDay).toHaveBeenCalledWith(day, 'dz:playable');
      // The dead one is not offered again on the retry.
      expect(poolService.pickTrack).toHaveBeenLastCalledWith(
        ['dz:silent'],
        undefined,
        expect.anything(),
      );
    });

    it('gives up rather than committing a day nobody can play', async () => {
      repository.findTrackIdForDay.mockResolvedValue(null);
      poolService.pickTrack.mockResolvedValue(track('dz:silent'));
      trackService.resolvePreview.mockResolvedValue(null);

      await expect(service.trackForDay(day)).rejects.toThrow(NotFoundException);
      expect(repository.claimDay).not.toHaveBeenCalled();
    });

    it('keeps a song out for a month', async () => {
      repository.findTrackIdForDay
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(null)
        .mockResolvedValue('dz:fresh');
      repository.trackIdsSince.mockResolvedValue(['dz:heard', 'dz:also']);
      poolService.pickTrack.mockResolvedValue(track('dz:fresh'));
      trackService.resolvePreview.mockResolvedValue('https://audio');

      await service.trackForDay(day);

      const since = repository.trackIdsSince.mock.calls[0][0] as Date;
      const daysBack =
        (day.getTime() - since.getTime()) / (24 * 60 * 60 * 1000);
      expect(daysBack).toBe(DAILY_TRACK_EXCLUSION_DAYS);
      expect(poolService.pickTrack).toHaveBeenCalledWith(
        ['dz:heard', 'dz:also'],
        undefined,
        expect.anything(),
      );
    });

    it.each([
      [0.1, FameTier.EASY],
      [0.9, FameTier.MEDIUM],
    ])('draws a %s roll from %s', async (roll, tier) => {
      repository.findTrackIdForDay
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(null)
        .mockResolvedValue('dz:fresh');
      repository.trackIdsSince.mockResolvedValue([]);
      poolService.pickTrack.mockResolvedValue(track('dz:fresh'));
      trackService.resolvePreview.mockResolvedValue('https://audio');
      const random = jest.spyOn(Math, 'random').mockReturnValue(roll);

      await service.trackForDay(day);

      expect(poolService.pickTrack).toHaveBeenCalledWith([], undefined, {
        tier,
      });
      random.mockRestore();
    });
  });

  describe('a date being filled by somebody else', () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    it('waits for the song they pick rather than picking another', async () => {
      redis.tryLock.mockResolvedValue(null);
      repository.findTrackIdForDay
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(null)
        .mockResolvedValue('dz:theirs');

      const result = service.trackForDay(day);
      await jest.advanceTimersByTimeAsync(DAILY_TRACK_LOCK_POLL_MS);

      expect((await result).id).toBe('dz:theirs');
      expect(poolService.pickTrack).not.toHaveBeenCalled();
    });

    it('goes ahead without the lock when they never finish', async () => {
      redis.tryLock.mockResolvedValue(null);
      repository.findTrackIdForDay.mockResolvedValue(null);
      poolService.pickTrack.mockResolvedValue(track('dz:mine'));
      trackService.resolvePreview.mockResolvedValue('https://audio');

      const result = service.trackForDay(day);
      await jest.advanceTimersByTimeAsync(DAILY_TRACK_LOCK_WAIT_MS * 2);

      expect((await result).id).toBe('dz:mine');
      expect(repository.claimDay).toHaveBeenCalledWith(day, 'dz:mine');
    });
  });

  it('fills once for a crowd that arrives together, and lets the lock go', async () => {
    repository.findTrackIdForDay.mockResolvedValue(null);
    poolService.pickTrack.mockResolvedValue(track('dz:1'));
    trackService.resolvePreview.mockResolvedValue('https://audio');

    await Promise.all(
      Array.from({ length: 25 }, () => service.trackForDay(day)),
    );

    expect(poolService.pickTrack).toHaveBeenCalledTimes(1);
    expect(release).toHaveBeenCalledTimes(1);
  });

  it('lets the lock go when the fill fails', async () => {
    repository.findTrackIdForDay.mockResolvedValue(null);
    poolService.pickTrack.mockRejectedValue(new Error('empty pool'));

    await expect(service.trackForDay(day)).rejects.toThrow('empty pool');
    expect(release).toHaveBeenCalledTimes(1);
  });

  it('starts the player even if letting the lock go fails', async () => {
    repository.findTrackIdForDay
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null)
      .mockResolvedValue('dz:1');
    poolService.pickTrack.mockResolvedValue(track('dz:1'));
    trackService.resolvePreview.mockResolvedValue('https://audio');
    release.mockRejectedValue(new Error('redis is gone'));

    await expect(service.trackForDay(day)).resolves.toEqual(track('dz:1'));
  });

  describe('fillAhead', () => {
    const now = new Date('2026-12-22T09:00:00Z');
    const claimed = () =>
      repository.claimDay.mock.calls.map(([date]: [Date]) =>
        date.toISOString().slice(0, 10),
      );

    beforeEach(() => {
      jest.useFakeTimers({ now });
      repository.findTrackIdForDay.mockResolvedValue(null);
      poolService.pickTrack.mockResolvedValue(track('dz:1'));
      trackService.resolvePreview.mockResolvedValue('https://audio');
    });
    afterEach(() => jest.useRealTimers());

    it('fills only the dates that have no song', async () => {
      const gaps = [
        new Date('2026-12-24T00:00:00Z'),
        new Date('2026-12-29T00:00:00Z'),
      ];
      repository.withoutTrack.mockResolvedValueOnce(gaps).mockResolvedValue([]);

      await service.fillAhead();

      const [asked] = repository.withoutTrack.mock.calls[0] as [Date[]];
      expect(asked).toHaveLength(9);
      expect(claimed()).toEqual(['2026-12-24', '2026-12-29']);
      expect(logger.error).not.toHaveBeenCalled();
    });

    it('stops at a date it cannot fill, and says once what is missing by tomorrow', async () => {
      repository.withoutTrack.mockImplementation((dates: Date[]) =>
        Promise.resolve(dates),
      );
      trackService.resolvePreview.mockResolvedValue(null);

      await service.fillAhead();

      expect(poolService.pickTrack).toHaveBeenCalledTimes(
        DAILY_TRACK_PICK_ATTEMPTS,
      );
      expect(logger.error).toHaveBeenCalledTimes(1);
      expect(logger.error).toHaveBeenCalledWith(
        'DAILY TRACK MISSING for 2026-12-21, 2026-12-22, 2026-12-23',
      );
    });
  });
});
