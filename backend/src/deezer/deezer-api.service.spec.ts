import type { RedisService } from '@redis/redis.service';
import type { AppLoggerService } from '../logger/logger.service';
import { DEEZER_FAILURES_TO_PAUSE, DEEZER_PAUSE_MS } from './consts';
import { DeezerApiService, isDeezerAnswer } from './deezer-api.service';

const reply = (body: unknown) => ({ ok: true, json: async () => body });

describe('DeezerApiService', () => {
  let service: DeezerApiService;
  const redis = { takeSlot: jest.fn() };
  const fetchMock = jest.fn();
  const ask = (background = false) =>
    service.get('/track/1', { timeoutMs: 1_000, background });

  beforeEach(() => {
    jest.resetAllMocks();
    jest.useFakeTimers();
    global.fetch = fetchMock as unknown as typeof fetch;
    redis.takeSlot.mockResolvedValue(0);
    fetchMock.mockResolvedValue(reply({ id: 1 }));
    service = new DeezerApiService(
      redis as unknown as RedisService,
      {
        child: () => ({ warn: jest.fn(), error: jest.fn() }),
      } as unknown as AppLoggerService,
    );
  });
  afterEach(() => jest.useRealTimers());

  it('tells "no such song" from "ask me later"', async () => {
    fetchMock.mockResolvedValueOnce(reply({ error: { code: 800 } }));
    const missing = await ask();
    fetchMock.mockResolvedValueOnce(reply({ error: { code: 4 } }));
    const throttled = await ask();
    fetchMock.mockRejectedValueOnce(new Error('timeout'));
    const silent = await ask();

    expect([missing, throttled, silent].map(isDeezerAnswer)).toEqual([
      true,
      false,
      false,
    ]);
  });

  it('waits for its turn when the shared quota is spent', async () => {
    redis.takeSlot.mockResolvedValueOnce(700).mockResolvedValueOnce(0);

    const asked = ask();
    await jest.advanceTimersByTimeAsync(699);
    expect(fetchMock).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(1);

    await expect(asked).resolves.toEqual({ ok: true, body: { id: 1 } });
  });

  it('gives a player up on a turn that is too far off, but lets an import wait', async () => {
    redis.takeSlot.mockResolvedValue(4_000);
    await expect(ask()).resolves.toEqual({ ok: false });

    redis.takeSlot.mockResolvedValueOnce(4_000).mockResolvedValue(0);
    const imported = ask(true);
    await jest.advanceTimersByTimeAsync(4_000);
    await expect(imported).resolves.toMatchObject({ ok: true });
  });

  it('keeps a share of the quota that imports cannot use', async () => {
    await ask();
    await ask(true);

    const [player, background] = redis.takeSlot.mock.calls.map(
      (call: unknown[]) => call[1] as number,
    );
    expect(background).toBeLessThan(player);
  });

  it('asks anyway when Redis cannot count', async () => {
    redis.takeSlot.mockRejectedValue(new Error('redis down'));

    await expect(ask()).resolves.toMatchObject({ ok: true });
  });

  describe('when Deezer stops answering', () => {
    beforeEach(async () => {
      fetchMock.mockRejectedValue(new Error('timeout'));
      for (let i = 0; i < DEEZER_FAILURES_TO_PAUSE; i++) await ask();
      fetchMock.mockClear();
    });

    it('fails at once instead of spending a timeout on every call', async () => {
      await expect(ask()).resolves.toEqual({ ok: false });
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('tries again after the pause, and goes on if that worked', async () => {
      jest.advanceTimersByTime(DEEZER_PAUSE_MS);
      fetchMock.mockResolvedValue(reply({ id: 1 }));

      await expect(ask()).resolves.toMatchObject({ ok: true });
      await expect(ask()).resolves.toMatchObject({ ok: true });
    });

    it('pauses again after one more failure', async () => {
      jest.advanceTimersByTime(DEEZER_PAUSE_MS);
      await ask();
      fetchMock.mockClear();

      await ask();
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('has an import wait the pause out', async () => {
      fetchMock.mockResolvedValue(reply({ id: 1 }));

      const imported = ask(true);
      await jest.advanceTimersByTimeAsync(DEEZER_PAUSE_MS);

      await expect(imported).resolves.toMatchObject({ ok: true });
    });
  });

  it('does not count "no such song" as Deezer being down', async () => {
    fetchMock.mockResolvedValue(reply({ error: { code: 800 } }));
    for (let i = 0; i < DEEZER_FAILURES_TO_PAUSE * 2; i++) await ask();

    expect(fetchMock).toHaveBeenCalledTimes(DEEZER_FAILURES_TO_PAUSE * 2);
  });
});
