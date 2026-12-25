import sharp from 'sharp';
import { AppLoggerService } from '../../logger/logger.service';
import { RedisService } from '../../redis/redis.service';
import { MAX_ROUNDS } from '../../game/consts';
import { CoverHintService } from './cover-hint.service';

const TRACK = { id: 't1', albumImageUrl: 'https://cdn.example/cover.jpg' };

describe('CoverHintService', () => {
  const stored = new Map<string, string>();
  const redis = {
    get: jest.fn((key: string) => Promise.resolve(stored.get(key) ?? null)),
    set: jest.fn((key: string, value: string) => {
      stored.set(key, value);
      return Promise.resolve();
    }),
  };
  const logger = { child: () => logger, warn: jest.fn() };
  const service = new CoverHintService(
    redis as unknown as RedisService,
    logger as unknown as AppLoggerService,
  );
  let fetchMock: jest.SpyInstance;

  beforeAll(async () => {
    // Hard black and white stripes, whose edges a blur wears down.
    const stripes = Buffer.from(
      `<svg width="640" height="640">${[0, 1, 2, 3]
        .map((i) => `<rect x="${i * 160}" width="80" height="640"/>`)
        .join('')}</svg>`,
    );
    const cover = await sharp(stripes)
      .flatten({ background: '#fff' })
      .jpeg()
      .toBuffer();
    fetchMock = jest
      .spyOn(global, 'fetch')
      .mockImplementation(() =>
        Promise.resolve(new Response(new Uint8Array(cover))),
      );
  });
  beforeEach(() => {
    stored.clear();
    fetchMock.mockClear();
  });
  afterAll(() => fetchMock.mockRestore());

  /** The biggest step between two neighbouring pixels along the middle row. */
  async function sharpestEdge(hint?: string): Promise<number> {
    const image = Buffer.from(hint!.split(',')[1], 'base64');
    const { data, info } = await sharp(image)
      .greyscale()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const start = info.width * Math.floor(info.height / 2) * info.channels;
    const row = Array.from(
      { length: info.width },
      (_, x) => data[start + x * info.channels],
    );
    return Math.max(
      ...row.slice(1).map((value, x) => Math.abs(value - row[x])),
    );
  }

  it('gets clearer every round, and starts with nothing to read', async () => {
    const seen: number[] = [];
    for (let round = 0; round < MAX_ROUNDS; round++) {
      seen.push(await sharpestEdge(await service.forRound(TRACK, round)));
    }

    expect(seen).toEqual([...seen].sort((a, b) => a - b));
    expect(seen[0]).toBeLessThan(10);
    expect(seen[MAX_ROUNDS - 1]).toBeGreaterThan(20);
    // Even the clearest is far from the 255 of the cover itself.
    expect(seen[MAX_ROUNDS - 1]).toBeLessThan(128);
  });

  it('is a small picture and never the address of the cover', async () => {
    const hint = await service.forRound(TRACK, MAX_ROUNDS - 1);

    expect(hint).toMatch(/^data:image\/webp;base64,/);
    expect(hint!.length).toBeLessThan(4000);
  });

  it('downloads a cover once for all of its rounds', async () => {
    await service.forRound(TRACK, 0);
    await service.forRound(TRACK, 1);

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('gives no hint, rather than an error, when the cover cannot be had', async () => {
    fetchMock.mockRejectedValueOnce(new Error('timed out'));

    await expect(service.forRound(TRACK, 0)).resolves.toBeUndefined();
    await expect(
      service.forRound({ id: 't2', albumImageUrl: null }, 0),
    ).resolves.toBeUndefined();
    expect(stored.size).toBe(0);
  });
});
