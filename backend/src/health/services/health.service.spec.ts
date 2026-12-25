import { HEALTH_TIMEOUT_MS } from '../../consts';
import { AppLoggerService } from '../../logger/logger.service';
import { PrismaService } from '../../prisma/prisma.service';
import { RedisService } from '../../redis/redis.service';
import { HealthService } from './health.service';

describe('HealthService', () => {
  const pingPostgres = jest.fn();
  const pingRedis = jest.fn();
  const logger = { log: jest.fn(), error: jest.fn() };
  let health: HealthService;

  const hung = () => new Promise<never>(() => undefined);

  beforeEach(() => {
    jest.resetAllMocks();
    jest.useFakeTimers();
    pingPostgres.mockResolvedValue(undefined);
    pingRedis.mockResolvedValue('PONG');
    health = new HealthService(
      { ping: pingPostgres } as unknown as PrismaService,
      { getClient: () => ({ ping: pingRedis }) } as unknown as RedisService,
      { child: () => logger } as unknown as AppLoggerService,
    );
  });

  afterEach(() => jest.useRealTimers());

  it('is up when both answer', async () => {
    expect(await health.check()).toEqual({ postgres: 'up', redis: 'up' });
  });

  it('names the one that is down and never says why to the caller', async () => {
    pingPostgres.mockRejectedValue(new Error('connect ECONNREFUSED 10.0.0.7'));

    expect(await health.check()).toEqual({ postgres: 'down', redis: 'up' });
  });

  it('gives up on one that never answers', async () => {
    pingRedis.mockImplementation(hung);

    const report = health.check();
    await jest.advanceTimersByTimeAsync(HEALTH_TIMEOUT_MS);

    expect(await report).toEqual({ postgres: 'up', redis: 'down' });
  });

  it('waits on a hung probe again instead of piling up new ones', async () => {
    pingPostgres.mockImplementation(hung);

    for (let i = 0; i < 5; i++) {
      const report = health.check();
      await jest.advanceTimersByTimeAsync(HEALTH_TIMEOUT_MS);
      await report;
    }

    expect(pingPostgres).toHaveBeenCalledTimes(1);
  });

  it('notices when it comes back, logging only the start and the end', async () => {
    pingRedis.mockRejectedValue(new Error('gone'));
    await health.check();
    await health.check();
    pingRedis.mockResolvedValue('PONG');

    expect(await health.check()).toEqual({ postgres: 'up', redis: 'up' });
    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(logger.log).toHaveBeenCalledTimes(1);
  });
});
