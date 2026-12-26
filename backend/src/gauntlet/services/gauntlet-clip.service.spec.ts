import { GauntletClipService } from './gauntlet-clip.service';
import { trimClip } from '../utils/trim-clip';
import type { RedisService } from '@redis/redis.service';
import type { AppLoggerService } from '../../logger/logger.service';

jest.mock('../utils/trim-clip');

const PREVIEW = 'https://cdnt-preview.dzcdn.net/api/1/1/a/b/c.mp3?hdnea=exp=1';
const CLIP = { contentType: 'audio/mpeg', audio: Buffer.from([1, 2, 3]) };

describe('GauntletClipService', () => {
  const cache = new Map<string, string>();
  const redis = {
    get: jest.fn((key: string) => Promise.resolve(cache.get(key) ?? null)),
    set: jest.fn((key: string, value: string) => {
      cache.set(key, value);
      return Promise.resolve();
    }),
  };
  const logger = { child: () => ({ warn: jest.fn() }) };
  const service = new GauntletClipService(
    redis as unknown as RedisService,
    logger as unknown as AppLoggerService,
  );
  const fetchMock = jest.spyOn(globalThis, 'fetch');

  beforeEach(() => {
    jest.clearAllMocks();
    cache.clear();
    jest.mocked(trimClip).mockReturnValue(CLIP);
    fetchMock.mockImplementation(() => Promise.resolve(new Response('song')));
  });
  afterAll(() => fetchMock.mockRestore());

  const clipOf = (url: string | null, seconds = 2) =>
    service.getClip('track-1', seconds, () => Promise.resolve(url));

  it('cuts a song once and hands out the same clip after that', async () => {
    expect(await clipOf(PREVIEW)).toEqual(CLIP);
    expect(await clipOf(PREVIEW)).toEqual(CLIP);

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('never hands one difficulty the clip of another', async () => {
    await clipOf(PREVIEW, 2);
    await clipOf(PREVIEW, 7);

    expect(jest.mocked(trimClip).mock.calls.map((call) => call[1])).toEqual([
      2, 7,
    ]);
  });

  it.each([
    'http://cdnt-preview.dzcdn.net/a.mp3',
    'https://dzcdn.net.example.com/a.mp3',
    'https://169.254.169.254/latest',
    'not a link',
  ])('fetches nothing from %s', async (url) => {
    expect(await clipOf(url)).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('follows no redirect and gives up in time', async () => {
    await clipOf(PREVIEW);

    expect(fetchMock).toHaveBeenCalledWith(PREVIEW, {
      redirect: 'error',
      signal: expect.any(AbortSignal),
    });
  });

  it('remembers nothing of a song whose link had expired', async () => {
    fetchMock.mockResolvedValueOnce(new Response('', { status: 403 }));

    expect(await clipOf(PREVIEW)).toBeNull();
    expect(await clipOf(PREVIEW)).toEqual(CLIP);
  });

  it('gives nothing when there is no link or the file cannot be cut', async () => {
    expect(await clipOf(null)).toBeNull();
    jest.mocked(trimClip).mockReturnValue(null);
    expect(await clipOf(PREVIEW)).toBeNull();
  });
});
