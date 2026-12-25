import { Test } from '@nestjs/testing';
import { RedisService } from '@redis/redis.service';
import { AppLoggerService } from '../../logger/logger.service';
import { DeezerApiService } from '../../deezer/deezer-api.service';
import { PreviewLookupService } from './preview-lookup.service';
import {
  PREVIEW_CACHE_TTL_SECONDS,
  PREVIEW_NOT_FOUND,
  PREVIEW_NOT_FOUND_TTL_SECONDS,
  PREVIEW_STAND_IN_TTL_SECONDS,
} from '../consts';

const QUERY = { title: 'Umbrella', artist: 'Rihanna' };
const ITUNES_URL = 'https://audio.itunes/preview.m4a';
const DEEZER_URL = 'https://cdns-preview.dzcdn.net/preview.mp3';
const DEEZER_ID = 908604612;

function reply(body: unknown) {
  return {
    ok: true,
    json: async () => body,
    text: async () => JSON.stringify(body),
  };
}
const itunesResponse = (results: unknown[]) => reply({ results });
const deezerResponse = (data: unknown[]) => reply({ data });
const quotaExceeded = () => reply({ error: { type: 'Exception', code: 4 } });
const signedFor = (seconds: number) =>
  `${DEEZER_URL}?hdnea=exp=${Math.floor(Date.now() / 1000) + seconds}~hmac=x`;
/** Deezer signs its preview links, so the id is re-minted on every read. */
function deezerMint() {
  return reply({ id: DEEZER_ID, preview: DEEZER_URL });
}
const deezerHit = {
  id: DEEZER_ID,
  title: 'Umbrella',
  artist: { name: 'Rihanna' },
  preview: DEEZER_URL,
};

describe('PreviewLookupService', () => {
  let service: PreviewLookupService;
  let redis: { get: jest.Mock; set: jest.Mock; takeSlot: jest.Mock };
  let fetchMock: jest.Mock;

  beforeEach(async () => {
    redis = {
      get: jest.fn().mockResolvedValue(null),
      set: jest.fn(),
      takeSlot: jest.fn().mockResolvedValue(0),
    };
    fetchMock = jest.fn();
    global.fetch = fetchMock as unknown as typeof fetch;

    const moduleRef = await Test.createTestingModule({
      providers: [
        PreviewLookupService,
        DeezerApiService,
        { provide: RedisService, useValue: redis },
        {
          provide: AppLoggerService,
          useValue: {
            child: () => ({
              warn: jest.fn(),
              log: jest.fn(),
              error: jest.fn(),
            }),
          },
        },
      ],
    }).compile();

    service = moduleRef.get(PreviewLookupService);
  });

  it('returns a cached iTunes url without calling out', async () => {
    redis.get.mockResolvedValue(`itunes|${ITUNES_URL}`);

    await expect(service.getPreviewUrl('t1', QUERY)).resolves.toBe(ITUNES_URL);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('re-mints a cached Deezer ref instead of replaying a signed url', async () => {
    redis.get.mockResolvedValueOnce(`deezer|${DEEZER_ID}`);
    fetchMock.mockResolvedValueOnce(deezerMint());

    await expect(service.getPreviewUrl('t1', QUERY)).resolves.toBe(DEEZER_URL);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toContain(`/track/${DEEZER_ID}`);
    expect(redis.set).not.toHaveBeenCalled();
  });

  it('caches the Deezer id, never the signed url', async () => {
    fetchMock
      .mockResolvedValueOnce(itunesResponse([]))
      .mockResolvedValueOnce(deezerResponse([deezerHit]))
      .mockResolvedValueOnce(deezerMint());

    await service.getPreviewUrl('t1', QUERY);

    const [, cached] = redis.set.mock.calls[0] as [string, string, number];
    expect(cached).toBe(`deezer|${DEEZER_ID}`);
    expect(cached).not.toContain('http');
  });

  it('returns null for a cached miss without retrying', async () => {
    redis.get.mockResolvedValue(PREVIEW_NOT_FOUND);

    await expect(service.getPreviewUrl('t1', QUERY)).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('prefers iTunes and never reaches Deezer', async () => {
    fetchMock.mockResolvedValueOnce(
      itunesResponse([
        {
          trackName: 'Umbrella',
          artistName: 'Rihanna',
          previewUrl: ITUNES_URL,
        },
      ]),
    );

    await expect(service.getPreviewUrl('t1', QUERY)).resolves.toBe(ITUNES_URL);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(redis.set).toHaveBeenCalledWith(
      'preview:t1',
      `itunes|${ITUNES_URL}`,
      PREVIEW_CACHE_TTL_SECONDS,
    );
  });

  it('ignores an iTunes hit for a different song and falls through to Deezer', async () => {
    fetchMock
      .mockResolvedValueOnce(
        itunesResponse([
          {
            trackName: 'Umbrella',
            artistName: 'The Baseballs',
            previewUrl: 'https://wrong.example/preview.m4a',
          },
        ]),
      )
      .mockResolvedValueOnce(deezerResponse([deezerHit]))
      .mockResolvedValueOnce(deezerMint());

    await expect(service.getPreviewUrl('t1', QUERY)).resolves.toBe(DEEZER_URL);
  });

  it('uses the ISRC lookup first when one is known', async () => {
    fetchMock
      .mockResolvedValueOnce(reply({ id: DEEZER_ID, preview: DEEZER_URL }))
      .mockResolvedValueOnce(deezerMint());

    await expect(
      service.getPreviewUrl('t1', { ...QUERY, isrc: 'USUM70706128' }),
    ).resolves.toBe(DEEZER_URL);
    expect(fetchMock.mock.calls[0][0]).toContain('isrc:USUM70706128');
  });

  it("treats Deezer's 200-with-error-body for an unknown ISRC as a miss", async () => {
    fetchMock
      .mockResolvedValueOnce(
        reply({ error: { type: 'DataException', code: 800 } }),
      )
      .mockResolvedValueOnce(
        itunesResponse([
          {
            trackName: 'Umbrella',
            artistName: 'Rihanna',
            previewUrl: ITUNES_URL,
          },
        ]),
      );

    await expect(
      service.getPreviewUrl('t1', { ...QUERY, isrc: 'NOTAREALISRC' }),
    ).resolves.toBe(ITUNES_URL);
  });

  it('survives a source throwing and still tries the next one', async () => {
    fetchMock
      .mockRejectedValueOnce(new Error('itunes down'))
      .mockResolvedValueOnce(deezerResponse([deezerHit]))
      .mockResolvedValueOnce(deezerMint());

    await expect(service.getPreviewUrl('t1', QUERY)).resolves.toBe(DEEZER_URL);
  });

  it('caches a miss when no source has the song', async () => {
    fetchMock
      .mockResolvedValueOnce(itunesResponse([]))
      .mockResolvedValueOnce(deezerResponse([]));

    await expect(service.getPreviewUrl('t1', QUERY)).resolves.toBeNull();
    expect(redis.set).toHaveBeenCalledWith(
      'preview:t1',
      PREVIEW_NOT_FOUND,
      PREVIEW_NOT_FOUND_TTL_SECONDS,
    );
  });

  // Cached as missing, a song looked up in a throttled moment had no audio
  // for the next day.
  it.each([
    ['Deezer is throttling', () => Promise.resolve(quotaExceeded())],
    ['Deezer is down', () => Promise.reject(new Error('timeout'))],
  ])('does not cache a miss when %s', async (_, deezer) => {
    fetchMock.mockResolvedValueOnce(itunesResponse([]));
    fetchMock.mockImplementationOnce(deezer);

    await expect(service.getPreviewUrl('t1', QUERY)).resolves.toBeNull();
    expect(redis.set).not.toHaveBeenCalled();
  });

  it('does not cache a miss when iTunes is throttling', async () => {
    fetchMock
      .mockResolvedValueOnce({ ok: false, status: 403 })
      .mockResolvedValueOnce(deezerResponse([]));

    await expect(service.getPreviewUrl('t1', QUERY)).resolves.toBeNull();
    expect(redis.set).not.toHaveBeenCalled();
  });

  describe('sharing a signed link', () => {
    const ref = { source: 'deezer' as const, value: String(DEEZER_ID) };

    it('keeps it only while eight minutes of it are left', async () => {
      const url = signedFor(15 * 60);
      fetchMock.mockResolvedValueOnce(reply({ id: DEEZER_ID, preview: url }));

      await expect(service.mint(ref)).resolves.toBe(url);

      const [key, value, ttl] = redis.set.mock.calls[0] as [
        string,
        string,
        number,
      ];
      expect([key, value]).toEqual([`preview-link:${DEEZER_ID}`, url]);
      expect(ttl).toBeGreaterThan(7 * 60 - 5);
      expect(ttl).toBeLessThanOrEqual(7 * 60);
    });

    it('hands out the shared one without asking Deezer', async () => {
      redis.get.mockResolvedValue('https://shared/link.mp3');

      await expect(service.mint(ref)).resolves.toBe('https://shared/link.mp3');
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('does not share one that is nearly spent, or that never says when', async () => {
      fetchMock
        .mockResolvedValueOnce(
          reply({ id: DEEZER_ID, preview: signedFor(5 * 60) }),
        )
        .mockResolvedValueOnce(deezerMint());

      await service.mint(ref);
      await service.mint(ref);

      expect(redis.set).not.toHaveBeenCalled();
    });

    it('makes one call for a crowd that arrives together', async () => {
      fetchMock.mockResolvedValue(deezerMint());

      const links = await Promise.all(
        Array.from({ length: 20 }, () => service.mint(ref)),
      );

      expect(new Set(links)).toEqual(new Set([DEEZER_URL]));
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });
  });

  describe('when Deezer gives no link for its own song', () => {
    const ref = { source: 'isrc' as const, value: String(DEEZER_ID) };
    const down = () => ({ ok: false, status: 503 });
    const umbrella = {
      trackName: 'Umbrella (feat. JAY-Z)',
      artistName: 'Rihanna',
      previewUrl: ITUNES_URL,
    };

    it('plays the iTunes clip of the same song, and keeps it for the date', async () => {
      fetchMock
        .mockResolvedValueOnce(down())
        .mockResolvedValueOnce(
          itunesResponse([
            { ...umbrella, artistName: 'The Baseballs', previewUrl: 'wrong' },
            umbrella,
          ]),
        );

      await expect(service.playableLink('t1', ref, QUERY)).resolves.toBe(
        ITUNES_URL,
      );
      expect(redis.set).toHaveBeenCalledWith(
        'preview-stand-in:t1',
        ITUNES_URL,
        PREVIEW_STAND_IN_TTL_SECONDS,
      );
    });

    it('stays on that clip once Deezer is back', async () => {
      redis.get.mockImplementation((key: string) =>
        Promise.resolve(key === 'preview-stand-in:t1' ? ITUNES_URL : null),
      );

      await expect(service.playableLink('t1', ref, QUERY)).resolves.toBe(
        ITUNES_URL,
      );
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('still asks Deezer first for a song iTunes does not have', async () => {
      redis.get.mockImplementation((key: string) =>
        Promise.resolve(
          key === 'preview-stand-in:t1' ? PREVIEW_NOT_FOUND : null,
        ),
      );
      fetchMock
        .mockResolvedValueOnce(deezerMint())
        .mockResolvedValueOnce(down());

      await expect(service.playableLink('t1', ref, QUERY)).resolves.toBe(
        DEEZER_URL,
      );
      await expect(service.playableLink('t1', ref, QUERY)).resolves.toBeNull();
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('remembers nothing when iTunes could not be asked either', async () => {
      fetchMock.mockResolvedValue(down());

      await expect(service.playableLink('t1', ref, QUERY)).resolves.toBeNull();
      expect(redis.set).not.toHaveBeenCalled();
    });

    it('asks iTunes once for a crowd', async () => {
      fetchMock.mockImplementation((url: string) =>
        Promise.resolve(
          url.includes('itunes') ? itunesResponse([umbrella]) : down(),
        ),
      );

      await Promise.all(
        Array.from({ length: 20 }, () =>
          service.playableLink('t1', ref, QUERY),
        ),
      );

      const asked = fetchMock.mock.calls.filter(([url]: [string]) =>
        url.includes('itunes'),
      );
      expect(asked).toHaveLength(1);
    });
  });
});
